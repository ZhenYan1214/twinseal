// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {Sentinel} from "./Sentinel.sol";

/// @notice ML-DSA-65 (FIPS 204) verifier, ZKNOX_dilithium65 ported to the Shanghai EVM.
///         `verify(pk, digest, sig)` checks a pure ML-DSA-65 signature with an empty context
///         over the 32-byte `digest` and returns this selector on success.
interface IMLDSA65Verifier {
    function verify(bytes calldata pk, bytes32 m, bytes calldata signature) external view returns (bytes4);
}

/// @title TwinSealVault
/// @notice Spending mandates for AI agents, enforced on-chain.
///
///         An owner deposits tUSD8 and signs a *mandate*: which agent may spend, to whom,
///         how much per payment, per day and in total, until when, and above what amount a
///         human must approve. The agent's key can only call `agentPay`. A payment outside the
///         mandate moves no money and is written to the chain as `Refused`, with the reason.
///
///         The rule that decides who may do what:
///         - Anything that GRANTS spending power (a new mandate, a withdrawal, a new
///           post-quantum key) needs two valid signatures over the same EIP-712 digest:
///           ECDSA (the owner's wallet) AND ML-DSA-65 (the owner's post-quantum key).
///         - Anything that REMOVES power (revoke one mandate, revoke all, reject a pending
///           payment) needs only the owner's wallet, so it is one click and fast.
///         - Approving a held payment also needs only the wallet, because it can never widen the
///           mandate: it releases one queued request, to the payee and amount the agent asked for,
///           once, and only if every rule of the mandate still holds at that moment.
///         - The agent may withdraw a payment it asked for that is still waiting (`cancel`). That only removes
///           power: nothing moves, and the request's ref and its place in the queue are freed.
///         - A payment `ref` (an invoice or order id) can be paid once per owner and payee, across
///           all of the owner's mandates, old and new. A second request with the same ref to the
///           same payee is refused as `DuplicateRef`, so the same bill is never paid twice.
///           A ref is used up by any payment that carried it, whatever the amount: if an agent pays the
///           wrong amount against an invoice, the shop sees an underpayment and issues a new invoice.
///         - There is deliberately no wallet-only recovery or upgrade path. Losing the post-quantum
///           key means the owner can still revoke, but cannot withdraw or grant power again; the
///           key is derived from a 32-byte seed the owner must back up.
///         - Nobody else can change anything. Sending tokens or anything else to the vault
///           never adds power; only `deposit` credits a balance, and deposits grant nothing.
///
///         Payees that are not on the list (open spending, off unless the mandate sets `openCap`):
///         - A list alone means the agent can never pay anyone new. With `openCap` the owner lets the agent
///           pay an unlisted payee a small amount, and the vault asks the Sentinel what other owners decided
///           about that payee. Enough owners vouch for it (`openTrust`) and none flags it: paid, within
///           `openCap` per payment and `openDailyCap` per day. Flagged by any owner: refused, without asking.
///           Anything else, a brand-new address included: held for the owner.
///         - The owner's answer is written to the Sentinel: approving vouches for the payee, `rejectAndFlag`
///           flags it. So does every list an owner signs. An owner whose vault already paid a payee can also
///           flag it afterwards (`flagPayee`), when a payment turns out to have been a scam or a shop is taken
///           over. One owner's decision reaches every other agent.
///         - The Sentinel can only make a payment stricter. The owner's own list always wins, and nothing
///           in the Sentinel lifts a cap.
///
///         Why both signatures: if ECDSA is broken (a stolen wallet key today, a quantum
///         computer later), the attacker still cannot create a mandate or withdraw from the
///         vault. If an agent key is stolen or the agent is prompt-injected, it can spend at
///         most what its mandate allows, only to the payees the owner listed.
///
/// @dev Shanghai EVM (Aevum): no transient storage, no MCOPY.
contract TwinSealVault is EIP712 {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ types

    struct Mandate {
        address owner;
        address agent;
        bytes32 payeesHash; // keccak256(abi.encodePacked(payees)), payees sorted ascending
        uint128 perPaymentCap;
        uint128 dailyCap;
        uint128 totalCap;
        uint128 approvalThreshold; // payments above this wait for the owner; type(uint128).max = never
        uint128 openCap; // most per payment to a payee that is not on the list; 0 = the list only
        uint128 openDailyCap; // most per UTC day to payees that are not on the list
        uint32 openTrust; // owners who must vouch for an unlisted payee before the agent may pay it unasked
        uint64 validUntil;
        uint64 nonce; // must equal the owner's mandate nonce; makes each signature single-use
    }

    struct MandateState {
        address owner;
        address agent;
        uint64 validUntil;
        uint64 epoch; // owner's epoch at creation; `revokeAll` bumps the epoch
        bool revoked;
        uint128 perPaymentCap;
        uint128 dailyCap;
        uint128 totalCap;
        uint128 approvalThreshold;
        uint128 spentTotal;
        uint128 spentToday;
        uint64 day;
        uint32 held; // payments of this mandate waiting for the owner, at most MAX_HELD
        uint128 openCap;
        uint128 openDailyCap;
        uint128 spentOpenToday;
        uint32 openTrust;
    }

    struct Account {
        uint128 balance;
        uint64 mandateNonce;
        uint64 withdrawNonce;
        uint64 epoch;
        bytes pqKey; // ML-DSA-65 key pointers (verifier.setKey output), empty = not registered
    }

    struct Pending {
        bytes32 mandateId;
        address payee;
        uint128 amount;
        bytes32 ref;
        uint8 status; // 1 = waiting, 2 = approved and paid, 3 = rejected, 4 = refused at approval or closed, 5 = cancelled by the agent
        uint64 at; // block time of the request
    }

    enum Reason {
        None,
        Revoked,
        Expired,
        PayeeNotAllowed,
        OverPerPaymentCap,
        OverDailyCap,
        OverTotalCap,
        InsufficientBalance,
        ZeroAmount,
        DuplicateRef,
        TooManyHeld,
        FlaggedPayee, // not on the list, and at least one owner flagged this payee
        OverOpenCap, // not on the list, and more than the mandate allows per payment to such a payee
        OverOpenDailyCap // not on the list, and over today's budget for such payees
    }

    // ------------------------------------------------------------------ constants

    /// @dev The payees are typed as `address[] payees`, so a wallet shows the allowlist itself, not a hash. EIP-712
    ///      encodes an address[] as keccak256 of its 32-byte words, which is `payeesHash` exactly.
    bytes32 public constant MANDATE_TYPEHASH = keccak256(
        "Mandate(address owner,address agent,address[] payees,uint128 perPaymentCap,uint128 dailyCap,uint128 totalCap,uint128 approvalThreshold,uint128 openCap,uint128 openDailyCap,uint32 openTrust,uint64 validUntil,uint64 nonce)"
    );
    bytes32 public constant WITHDRAW_TYPEHASH =
        keccak256("Withdraw(address owner,address to,uint128 amount,uint64 nonce,uint64 deadline)");
    bytes32 public constant SET_PQ_KEY_TYPEHASH = keccak256("SetPqKey(address owner,bytes32 keyHash,uint64 nonce)");

    uint256 public constant MAX_PAYEES = 16;
    /// @notice Held payments one mandate may have open at once, so an agent can't flood the owner's queue.
    uint32 public constant MAX_HELD = 8;

    // ------------------------------------------------------------------ storage

    IERC20 public immutable token;
    IMLDSA65Verifier public immutable pqVerifier;
    /// @notice What owners decided about payees. Created by this vault, written only by it, readable by anyone.
    Sentinel public immutable sentinel;

    mapping(address owner => Account) private _accounts;
    mapping(bytes32 mandateId => MandateState) private _mandates;
    mapping(bytes32 mandateId => mapping(address payee => bool)) public isPayee;
    mapping(bytes32 mandateId => address[]) private _payees;
    mapping(uint256 requestId => Pending) private _pending;
    uint256 public pendingCount;
    /// @notice Per owner, payee and ref: 0 = unused, 1 = held for approval, 2 = paid. Shared by all of
    ///         the owner's mandates, so a new mandate can't pay an old bill again. A zero ref is never tracked.
    mapping(address owner => mapping(address payee => mapping(bytes32 ref => uint8))) public refState;
    /// @notice Whether any of the owner's mandates ever paid this payee. Only then may the owner flag it by hand.
    mapping(address owner => mapping(address payee => bool)) public hasPaid;

    // ------------------------------------------------------------------ events

    event Deposited(address indexed owner, address indexed from, uint256 amount);
    event PqKeySet(address indexed owner, bytes32 keyHash);
    event MandateCreated(
        bytes32 indexed mandateId, address indexed owner, address indexed agent, address[] payees, Mandate mandate
    );
    event Paid(bytes32 indexed mandateId, address indexed payee, uint256 amount, bytes32 ref);
    event Refused(bytes32 indexed mandateId, address indexed payee, uint256 amount, bytes32 ref, Reason reason);
    event ApprovalRequested(
        uint256 indexed requestId, bytes32 indexed mandateId, address indexed payee, uint256 amount, bytes32 ref
    );
    event ApprovalResolved(uint256 indexed requestId, bool approved);
    event MandateRevoked(bytes32 indexed mandateId);
    event AllRevoked(address indexed owner, uint64 newEpoch);
    event Withdrawn(address indexed owner, address indexed to, uint256 amount);

    // ------------------------------------------------------------------ errors

    error NotAgent();
    error NotOwner();
    error BadEcdsaSignature();
    error BadPqSignature();
    error NoPqKey();
    error BadNonce();
    error BadPayees();
    error MandateExists();
    error UnknownMandate();
    error NotWaiting();
    error InsufficientBalanceForWithdraw();
    error ZeroAddress();
    error BadMandate();
    error StillValid();
    error SignatureExpired();
    error PayeeListed();
    error NeverPaid();

    constructor(IERC20 token_, IMLDSA65Verifier pqVerifier_) EIP712("TwinSealVault", "2") {
        if (address(token_) == address(0) || address(pqVerifier_) == address(0)) revert ZeroAddress();
        token = token_;
        pqVerifier = pqVerifier_;
        sentinel = new Sentinel();
    }

    // ================================================================== owner: grant power (two signatures)

    /// @notice Register or replace the owner's ML-DSA-65 key.
    /// @dev First registration: the owner's wallet sends the transaction (ECDSA) and proves it holds
    ///      the new post-quantum key by signing with it. Replacing a key also needs a signature from
    ///      the CURRENT post-quantum key, so a stolen wallet alone cannot swap the key.
    /// @param pqKey The key pointers returned by the verifier's `setKey`.
    /// @param newKeySig ML-DSA-65 signature by the new key over the SetPqKey digest.
    /// @param currentKeySig ML-DSA-65 signature by the current key over the same digest (empty on first registration).
    function setPqKey(bytes calldata pqKey, bytes calldata newKeySig, bytes calldata currentKeySig) external {
        Account storage acct = _accounts[msg.sender];
        bytes32 digest = setPqKeyDigest(msg.sender, keccak256(pqKey), acct.mandateNonce);
        if (!_pqValid(pqKey, digest, newKeySig)) revert BadPqSignature();
        if (acct.pqKey.length != 0 && !_pqValid(acct.pqKey, digest, currentKeySig)) revert BadPqSignature();
        acct.pqKey = pqKey;
        acct.mandateNonce++; // invalidates any mandate signed but not yet submitted
        emit PqKeySet(msg.sender, keccak256(pqKey));
    }

    /// @notice Create a mandate. Anyone may submit it (the owner, a relayer, the agent); it only
    ///         takes effect if the owner signed it with BOTH keys.
    ///         Every payee on the list is recorded in the Sentinel as vouched for by this owner.
    /// @param payees The allowed payees, sorted ascending, no duplicates, at most 16. May be empty only when the
    ///               mandate allows open spending (`openCap` above zero).
    function createMandate(
        Mandate calldata m,
        address[] calldata payees,
        bytes calldata ecdsaSig,
        bytes calldata pqSig
    ) external returns (bytes32 mandateId) {
        Account storage acct = _accounts[m.owner];
        if (m.nonce != acct.mandateNonce) revert BadNonce();
        if (payees.length > MAX_PAYEES || (payees.length == 0 && m.openCap == 0)) revert BadPayees();
        for (uint256 i = 1; i < payees.length; i++) {
            if (payees[i] <= payees[i - 1]) revert BadPayees();
        }
        if (keccak256(abi.encodePacked(payees)) != m.payeesHash) revert BadPayees();
        if (m.agent == address(0) || (payees.length != 0 && payees[0] == address(0))) revert ZeroAddress();
        if (m.validUntil <= block.timestamp) revert BadMandate();
        // open spending always asks a human about a payee nobody vouches for, and its daily budget fits one payment
        if (m.openCap != 0 ? (m.openTrust == 0 || m.openDailyCap < m.openCap) : (m.openDailyCap != 0 || m.openTrust != 0)) {
            revert BadMandate();
        }
        for (uint256 i = 0; i < payees.length; i++) {
            if (payees[i] == address(this)) revert BadPayees(); // a payment to the vault would be stuck
        }

        mandateId = mandateDigest(m);
        if (ECDSA.recover(mandateId, ecdsaSig) != m.owner) revert BadEcdsaSignature();
        if (acct.pqKey.length == 0) revert NoPqKey();
        if (!_pqValid(acct.pqKey, mandateId, pqSig)) revert BadPqSignature();
        if (_mandates[mandateId].owner != address(0)) revert MandateExists();

        acct.mandateNonce++;
        MandateState storage s = _mandates[mandateId];
        s.owner = m.owner;
        s.agent = m.agent;
        s.validUntil = m.validUntil;
        s.epoch = acct.epoch;
        s.perPaymentCap = m.perPaymentCap;
        s.dailyCap = m.dailyCap;
        s.totalCap = m.totalCap;
        s.approvalThreshold = m.approvalThreshold;
        s.openCap = m.openCap;
        s.openDailyCap = m.openDailyCap;
        s.openTrust = m.openTrust;
        for (uint256 i = 0; i < payees.length; i++) {
            isPayee[mandateId][payees[i]] = true;
            sentinel.vouch(payees[i], m.owner);
        }
        _payees[mandateId] = payees;
        emit MandateCreated(mandateId, m.owner, m.agent, payees, m);
    }

    /// @notice Withdraw from the vault. Needs the owner's wallet (the transaction) AND a post-quantum
    ///         signature, so a stolen or quantum-broken ECDSA key cannot drain the vault.
    ///         The signature carries a deadline: one that was never used (say, it reverted for lack of balance)
    ///         stops working at that time instead of staying valid until the next withdrawal.
    function withdraw(address to, uint128 amount, uint64 deadline, bytes calldata pqSig) external {
        Account storage acct = _accounts[msg.sender];
        if (to == address(0)) revert ZeroAddress();
        if (acct.pqKey.length == 0) revert NoPqKey();
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest = withdrawDigest(msg.sender, to, amount, acct.withdrawNonce, deadline);
        if (!_pqValid(acct.pqKey, digest, pqSig)) revert BadPqSignature();
        if (acct.balance < amount) revert InsufficientBalanceForWithdraw();
        acct.withdrawNonce++;
        acct.balance -= amount;
        token.safeTransfer(to, amount);
        emit Withdrawn(msg.sender, to, amount);
    }

    // ================================================================== owner: remove power (one signature)

    /// @notice Stop one mandate now.
    function revoke(bytes32 mandateId) external {
        MandateState storage s = _mandates[mandateId];
        if (s.owner == address(0)) revert UnknownMandate();
        if (s.owner != msg.sender) revert NotOwner();
        s.revoked = true;
        emit MandateRevoked(mandateId);
    }

    /// @notice Kill switch: stop every mandate the caller has ever created, cancel any mandate that is
    ///         signed but not yet submitted (its nonce no longer matches), and void every held payment
    ///         (approving one afterwards is refused as `Revoked`; anyone can close them with `expire`).
    function revokeAll() external {
        Account storage acct = _accounts[msg.sender];
        uint64 e = ++acct.epoch;
        acct.mandateNonce++;
        emit AllRevoked(msg.sender, e);
    }

    /// @notice Approve a payment that waits for the owner: one above the approval threshold, or one to a payee
    ///         that is not on the list and that too few owners vouch for. The mandate's rules are checked again
    ///         now; if they no longer hold, nothing moves. Approving an unlisted payee vouches for it in the
    ///         Sentinel, but it does not override a flag: a payee flagged in the meantime is refused.
    function approve(uint256 requestId) external {
        Pending storage p = _pending[requestId];
        if (p.status != 1) revert NotWaiting();
        MandateState storage s = _mandates[p.mandateId];
        if (s.owner != msg.sender) revert NotOwner();
        s.held--;
        // the request's own ref was reserved when it was queued, so it is not checked again here
        (Reason r,) = _check(s, p.mandateId, p.payee, p.amount, bytes32(0), true);
        if (r != Reason.None) {
            p.status = 4;
            _releaseRef(s.owner, p.payee, p.ref);
            emit ApprovalResolved(requestId, false);
            emit Refused(p.mandateId, p.payee, p.amount, p.ref, r);
            return;
        }
        p.status = 2;
        emit ApprovalResolved(requestId, true);
        _pay(s, p.mandateId, p.payee, p.amount, p.ref);
        if (!isPayee[p.mandateId][p.payee]) sentinel.vouch(p.payee, msg.sender);
    }

    /// @notice Reject a payment that was waiting for approval.
    function reject(uint256 requestId) external {
        _reject(requestId);
    }

    /// @notice Reject a waiting payment to a payee that is not on the list, and flag that payee in the Sentinel,
    ///         so other owners' agents stop paying it unasked. For when the owner believes the request was a
    ///         trick; plain `reject` is for "not now" or "not this amount".
    function rejectAndFlag(uint256 requestId) external {
        Pending storage p = _pending[requestId];
        if (p.status == 1 && isPayee[p.mandateId][p.payee]) revert PayeeListed();
        address payee = p.payee;
        _reject(requestId);
        sentinel.flag(payee, msg.sender);
    }

    /// @notice Flag a payee this owner's vault has already paid: the payment was a scam, or the shop was taken
    ///         over since. Every other owner's agent stops paying it unasked; owners who list it themselves are
    ///         not affected. It only removes power, so the wallet alone is enough, like `revoke`. Only an owner
    ///         who really paid the payee can do this, the way only a buyer can leave a verified review.
    ///         The owner's own mandates that list the payee still pay it: revoke them to stop that too.
    function flagPayee(address payee) external {
        if (!hasPaid[msg.sender][payee]) revert NeverPaid();
        sentinel.flag(payee, msg.sender);
    }

    /// @notice Close a held payment whose mandate was revoked (one or all) or has expired. It could
    ///         never be approved anyway; closing it frees its invoice ref and its place in the queue.
    ///         Anyone may call it: it moves nothing and grants nothing.
    function expire(uint256 requestId) external {
        Pending storage p = _pending[requestId];
        if (p.status != 1) revert NotWaiting();
        MandateState storage s = _mandates[p.mandateId];
        if (!s.revoked && s.epoch == _accounts[s.owner].epoch && block.timestamp <= s.validUntil) revert StillValid();
        s.held--;
        p.status = 4;
        _releaseRef(s.owner, p.payee, p.ref);
        emit ApprovalResolved(requestId, false);
    }

    /// @notice The agent withdraws one of its own payments that is waiting for the owner. It removes power,
    ///         so the agent's key is enough: nothing moves, and the request's invoice ref and its place in the
    ///         queue are freed. Without it, held requests the owner never answers would fill the queue for good.
    function cancel(uint256 requestId) external {
        Pending storage p = _pending[requestId];
        if (p.status != 1) revert NotWaiting();
        MandateState storage s = _mandates[p.mandateId];
        if (msg.sender != s.agent) revert NotAgent();
        s.held--;
        p.status = 5;
        _releaseRef(s.owner, p.payee, p.ref);
        emit ApprovalResolved(requestId, false);
    }

    // ================================================================== funds in

    /// @notice Credit `owner`'s balance with tokens the caller approved. Anyone may fund any owner;
    ///         funding grants no power. The owner must have a post-quantum key first: otherwise the
    ///         first `setPqKey` would need only the wallet, and the funds would rest on ECDSA alone.
    function deposit(address owner, uint128 amount) external {
        if (owner == address(0)) revert ZeroAddress();
        if (_accounts[owner].pqKey.length == 0) revert NoPqKey();
        _accounts[owner].balance += amount;
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(owner, msg.sender, amount);
    }

    // ================================================================== agent

    /// @notice The agent asks to pay `payee`. Inside the mandate: paid now, or queued for the owner if it is
    ///         above the approval threshold or goes to an unlisted payee that too few owners vouch for.
    ///         Outside the mandate: nothing moves and a `Refused` event records the attempt and the reason;
    ///         if the payee was the problem, the Sentinel records the attempt too. Only the mandate's agent
    ///         may call this.
    /// @param ref The bill being paid (an invoice or order id, hashed). Each one is paid once per owner and
    ///            payee; zero means untracked.
    /// @return status 0 = paid, 1 = waiting for approval, 2 = refused
    /// @return reason Why it was refused (Reason.None otherwise)
    function agentPay(bytes32 mandateId, address payee, uint128 amount, bytes32 ref)
        external
        returns (uint8 status, Reason reason)
    {
        MandateState storage s = _mandates[mandateId];
        if (s.owner == address(0)) revert UnknownMandate();
        if (msg.sender != s.agent) revert NotAgent();

        bool hold;
        (reason, hold) = _check(s, mandateId, payee, amount, ref, false);
        if (reason != Reason.None) {
            emit Refused(mandateId, payee, amount, ref, reason);
            if (
                (reason == Reason.PayeeNotAllowed || reason == Reason.FlaggedPayee || reason == Reason.OverOpenCap)
                    && payee != address(0) && payee != address(this)
            ) sentinel.attempt(payee, s.owner);
            return (2, reason);
        }
        if (hold) {
            if (s.held >= MAX_HELD) {
                emit Refused(mandateId, payee, amount, ref, Reason.TooManyHeld);
                return (2, Reason.TooManyHeld);
            }
            s.held++;
            uint256 requestId = ++pendingCount;
            _pending[requestId] = Pending(mandateId, payee, amount, ref, 1, uint64(block.timestamp));
            if (ref != bytes32(0)) refState[s.owner][payee][ref] = 1;
            emit ApprovalRequested(requestId, mandateId, payee, amount, ref);
            return (1, Reason.None);
        }
        _pay(s, mandateId, payee, amount, ref);
        return (0, Reason.None);
    }

    // ================================================================== views

    function mandateDigest(Mandate calldata m) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    MANDATE_TYPEHASH,
                    m.owner,
                    m.agent,
                    m.payeesHash,
                    m.perPaymentCap,
                    m.dailyCap,
                    m.totalCap,
                    m.approvalThreshold,
                    m.openCap,
                    m.openDailyCap,
                    m.openTrust,
                    m.validUntil,
                    m.nonce
                )
            )
        );
    }

    function withdrawDigest(address owner, address to, uint128 amount, uint64 nonce, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(WITHDRAW_TYPEHASH, owner, to, amount, nonce, deadline)));
    }

    function setPqKeyDigest(address owner, bytes32 keyHash, uint64 nonce) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(SET_PQ_KEY_TYPEHASH, owner, keyHash, nonce)));
    }

    function account(address owner)
        external
        view
        returns (uint128 balance, uint64 mandateNonce, uint64 withdrawNonce, uint64 epoch, bytes memory pqKey)
    {
        Account storage a = _accounts[owner];
        return (a.balance, a.mandateNonce, a.withdrawNonce, a.epoch, a.pqKey);
    }

    function mandate(bytes32 mandateId) external view returns (MandateState memory) {
        return _mandates[mandateId];
    }

    function payees(bytes32 mandateId) external view returns (address[] memory) {
        return _payees[mandateId];
    }

    function pending(uint256 requestId) external view returns (Pending memory) {
        return _pending[requestId];
    }

    /// @notice What `agentPay` would do right now, without doing it (for UIs and agents).
    function preview(bytes32 mandateId, address payee, uint128 amount) external view returns (Reason) {
        MandateState storage s = _mandates[mandateId];
        if (s.owner == address(0)) revert UnknownMandate();
        (Reason r,) = _check(s, mandateId, payee, amount, bytes32(0), false);
        return r;
    }

    /// @notice Like `preview`, and also says whether this ref was already paid or is held.
    function previewRef(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) external view returns (Reason) {
        MandateState storage s = _mandates[mandateId];
        if (s.owner == address(0)) revert UnknownMandate();
        (Reason r,) = _check(s, mandateId, payee, amount, ref, false);
        return r;
    }

    /// @notice The full answer `agentPay` would give right now: 0 = it would pay, 1 = it would wait for the
    ///         owner, 2 = it would be refused for `reason`. Pass a zero ref to leave the invoice check out.
    function check(bytes32 mandateId, address payee, uint128 amount, bytes32 ref)
        external
        view
        returns (uint8 outcome, Reason reason)
    {
        MandateState storage s = _mandates[mandateId];
        if (s.owner == address(0)) revert UnknownMandate();
        bool hold;
        (reason, hold) = _check(s, mandateId, payee, amount, ref, false);
        if (reason != Reason.None) return (2, reason);
        if (hold && s.held >= MAX_HELD) return (2, Reason.TooManyHeld);
        return (hold ? 1 : 0, Reason.None);
    }

    // ================================================================== internal

    /// @param approving The owner is approving a held request: a human has decided, so neither the approval
    ///                  threshold nor the number of vouches is asked again. Every cap and a flag still apply.
    /// @return reason Why the payment is refused, or None.
    /// @return hold The payment is allowed but must wait for the owner.
    function _check(
        MandateState storage s,
        bytes32 mandateId,
        address payee,
        uint128 amount,
        bytes32 ref,
        bool approving
    ) private view returns (Reason reason, bool hold) {
        if (amount == 0) return (Reason.ZeroAmount, false);
        if (s.revoked || s.epoch != _accounts[s.owner].epoch) return (Reason.Revoked, false);
        if (block.timestamp > s.validUntil) return (Reason.Expired, false);
        bool listed = isPayee[mandateId][payee];
        if (!listed) {
            if (s.openCap == 0 || payee == address(0) || payee == address(this)) return (Reason.PayeeNotAllowed, false);
            (uint32 vouches, uint32 flags) = sentinel.counts(payee);
            // one flag is enough: vouches can't outvote it, so fake owners can't vouch a flagged scam back in
            if (flags != 0) return (Reason.FlaggedPayee, false);
            if (amount > s.openCap) return (Reason.OverOpenCap, false);
            // nobody flags it and enough owners vouch: no need to ask. Anything less waits for the owner.
            hold = !approving && vouches < s.openTrust;
        }
        if (ref != bytes32(0) && refState[s.owner][payee][ref] != 0) return (Reason.DuplicateRef, false);
        if (amount > s.perPaymentCap) return (Reason.OverPerPaymentCap, false);
        bool sameDay = s.day == block.timestamp / 1 days;
        if (!listed && (sameDay ? s.spentOpenToday : 0) + uint256(amount) > s.openDailyCap) {
            return (Reason.OverOpenDailyCap, false);
        }
        if ((sameDay ? s.spentToday : 0) + uint256(amount) > s.dailyCap) return (Reason.OverDailyCap, false);
        if (uint256(s.spentTotal) + amount > s.totalCap) return (Reason.OverTotalCap, false);
        if (_accounts[s.owner].balance < amount) return (Reason.InsufficientBalance, false);
        if (!approving && amount > s.approvalThreshold) hold = true;
        return (Reason.None, hold);
    }

    function _pay(MandateState storage s, bytes32 mandateId, address payee, uint128 amount, bytes32 ref) private {
        uint64 today = uint64(block.timestamp / 1 days);
        if (s.day != today) {
            s.day = today;
            s.spentToday = 0;
            s.spentOpenToday = 0;
        }
        if (!isPayee[mandateId][payee]) s.spentOpenToday += amount;
        s.spentToday += amount;
        s.spentTotal += amount;
        if (ref != bytes32(0)) refState[s.owner][payee][ref] = 2;
        hasPaid[s.owner][payee] = true;
        _accounts[s.owner].balance -= amount;
        token.safeTransfer(payee, amount);
        emit Paid(mandateId, payee, amount, ref);
    }

    function _reject(uint256 requestId) private {
        Pending storage p = _pending[requestId];
        if (p.status != 1) revert NotWaiting();
        MandateState storage s = _mandates[p.mandateId];
        if (s.owner != msg.sender) revert NotOwner();
        s.held--;
        p.status = 3;
        _releaseRef(msg.sender, p.payee, p.ref);
        emit ApprovalResolved(requestId, false);
    }

    function _releaseRef(address owner, address payee, bytes32 ref) private {
        if (ref != bytes32(0)) refState[owner][payee][ref] = 0;
    }

    function _pqValid(bytes memory pqKey, bytes32 digest, bytes calldata sig) private view returns (bool) {
        if (sig.length != 3309) return false;
        try pqVerifier.verify(pqKey, digest, sig) returns (bytes4 r) {
            return r == IMLDSA65Verifier.verify.selector;
        } catch {
            return false;
        }
    }
}

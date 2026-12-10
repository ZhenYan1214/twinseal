// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TwinSealVault, IMLDSA65Verifier} from "../src/TwinSealVault.sol";
import {Sentinel} from "../src/Sentinel.sol";
import {MockPQVerifier} from "../src/mocks/MockPQVerifier.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Drives the vault with random sequences of everything anyone can do: owners create mandates, deposit,
///         withdraw, approve, reject and revoke; agents pay and cancel; anyone funds, gifts and expires; an attacker
///         tries the owner's and the agent's calls. Time moves forward between calls. The handler records what
///         happened (ghost variables), and the invariant contract checks the vault against it after every call.
contract VaultHandler is Test {
    TwinSealVault public immutable vault;
    MockUSD8 public immutable token;
    MockPQVerifier public immutable pq;

    address[2] public owners;
    uint256[2] internal ownerKeys;
    bytes[2] internal pqKeys;
    address[2] public agents;
    /// Ascending, so any subset is already in the order createMandate wants.
    address[3] public shops = [address(0x5001), address(0x5002), address(0x5003)];
    address public immutable stranger = makeAddr("stranger");
    /// A payee on nobody's first list: open spending may pay it once an owner approves it.
    address public immutable newcomer = makeAddr("newcomer");
    Sentinel public immutable sentinel;
    address internal immutable funder = makeAddr("funder");
    uint256 internal immutable strangerKey;

    bytes32[] public mandateIds;
    mapping(bytes32 => uint256) public ownerOf; // index into owners
    uint256[] public requestIds;

    // ---- ghosts
    /// Tokens sent straight to the vault, outside deposit: they must credit nobody.
    uint256 public ghostGifts;
    /// Every (owner, payee, ref) that was paid, and how many times.
    bytes32[] public paidRefKeys;
    mapping(bytes32 => uint256) public paidRefCount;
    mapping(bytes32 => address) public paidRefOwner;
    mapping(bytes32 => address) public paidRefPayee;
    mapping(bytes32 => bytes32) public paidRefRef;
    /// How often each outcome happened, to see that a campaign reaches the interesting paths.
    uint256 public paidNow;
    uint256 public held;
    uint256 public refused;
    uint256 public approvedPaid;
    uint256 public paidOpen;
    uint256 public heldOpen;
    uint256 public flagged;
    uint256 public withdrawals;
    mapping(uint8 => uint256) public reasonCount;
    /// Set when the vault did something it must never do; `why` says what.
    bool public breach;
    string public why;

    constructor() {
        token = new MockUSD8();
        pq = new MockPQVerifier();
        vault = new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(pq)));
        sentinel = vault.sentinel();
        (, strangerKey) = makeAddrAndKey("stranger");
        for (uint256 i = 0; i < 2; i++) {
            (owners[i], ownerKeys[i]) = makeAddrAndKey(string.concat("owner", vm.toString(i)));
            agents[i] = makeAddr(string.concat("agent", vm.toString(i)));
            pqKeys[i] = abi.encodePacked("pq-key-", i);
            token.mint(owners[i], 1_000e6);
            vm.startPrank(owners[i]);
            token.approve(address(vault), type(uint256).max);
            (, uint64 nonce,,,) = vault.account(owners[i]);
            bytes32 d = vault.setPqKeyDigest(owners[i], keccak256(pqKeys[i]), nonce);
            vault.setPqKey(pqKeys[i], pq.fakeSign(pqKeys[i], d), "");
            vault.deposit(owners[i], 20e6);
            vm.stopPrank();
        }
        token.mint(funder, 1_000e6);
        vm.prank(funder);
        token.approve(address(vault), type(uint256).max);
        vm.warp(1_800_000_000);
    }

    function _flag(string memory what) internal {
        if (!breach) {
            breach = true;
            why = what;
        }
    }

    function mandateCount() external view returns (uint256) {
        return mandateIds.length;
    }

    function requestCount() external view returns (uint256) {
        return requestIds.length;
    }

    function paidRefKeyCount() external view returns (uint256) {
        return paidRefKeys.length;
    }

    function _ref(uint256 sel) internal pure returns (bytes32) {
        sel = sel % 5;
        return sel == 0 ? bytes32(0) : keccak256(abi.encode("invoice", sel)); // a small set, so refs collide often
    }

    function _recordPaid(address owner, address payee, bytes32 ref) internal {
        if (ref == bytes32(0)) return;
        bytes32 k = keccak256(abi.encode(owner, payee, ref));
        if (paidRefCount[k] == 0) {
            paidRefKeys.push(k);
            paidRefOwner[k] = owner;
            paidRefPayee[k] = payee;
            paidRefRef[k] = ref;
        }
        if (++paidRefCount[k] > 1) _flag("the same ref was paid twice to the same payee");
    }

    function _active(bytes32 id) internal view returns (bool) {
        TwinSealVault.MandateState memory s = vault.mandate(id);
        (,,, uint64 epoch,) = vault.account(s.owner);
        return !s.revoked && s.epoch == epoch && block.timestamp <= s.validUntil;
    }

    // ================================================================ owners

    function createMandate(
        uint256 o,
        uint256 a,
        uint256 mask,
        uint128 per,
        uint128 daily,
        uint128 total,
        uint128 threshold,
        uint64 duration,
        uint128 open
    ) external {
        o %= 2;
        // two mandates in three allow open spending; one in four of those has an empty list
        bool opens = open % 3 != 0;
        address[] memory payees = opens && mask % 4 == 0 ? new address[](0) : _subset(mask);
        TwinSealVault.Mandate memory m = _blank(o, agents[a % 2], payees);
        if (opens) {
            m.openCap = uint128(bound(open, 1, 1e6));
            m.openDailyCap = uint128(bound(uint256(open) * 7, m.openCap, 3e6));
            m.openTrust = uint32(1 + (open / 3) % 2);
        }
        m.perPaymentCap = uint128(bound(per, 0, 3e6));
        m.dailyCap = uint128(bound(daily, 0, 6e6));
        m.totalCap = uint128(bound(total, 0, 12e6));
        m.approvalThreshold = uint128(bound(threshold, 0, 2e6));
        m.validUntil = uint64(block.timestamp + bound(duration, 1 hours, 10 days));
        bytes32 id = _submit(o, m, payees);
        mandateIds.push(id);
        ownerOf[id] = o;
    }

    /// A non-empty subset of the shops, in ascending order.
    function _subset(uint256 mask) internal view returns (address[] memory payees) {
        mask = bound(mask, 1, 7);
        payees = new address[]((mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1));
        uint256 n;
        for (uint256 i = 0; i < 3; i++) if (mask & (1 << i) != 0) payees[n++] = shops[i];
    }

    function _blank(uint256 o, address agent, address[] memory payees) internal view returns (TwinSealVault.Mandate memory m) {
        (, uint64 nonce,,,) = vault.account(owners[o]);
        m.owner = owners[o];
        m.agent = agent;
        m.payeesHash = keccak256(abi.encodePacked(payees));
        m.nonce = nonce;
    }

    /// Signs with the owner's wallet key and post-quantum key, and submits.
    function _submit(uint256 o, TwinSealVault.Mandate memory m, address[] memory payees) internal returns (bytes32) {
        bytes32 d = vault.mandateDigest(m);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKeys[o], d);
        return vault.createMandate(m, payees, abi.encodePacked(r, s, v), pq.fakeSign(pqKeys[o], d));
    }

    function deposit(uint256 o, uint128 amount) external {
        amount = uint128(bound(amount, 1, 5e6));
        vm.prank(funder); // anyone may fund any owner
        vault.deposit(owners[o % 2], amount);
    }

    function withdraw(uint256 o, uint128 amount) external {
        o %= 2;
        (uint128 balance,, uint64 wNonce,,) = vault.account(owners[o]);
        amount = uint128(bound(amount, 0, balance));
        // signed before the prank: an external call in the arguments would use the prank up
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes memory sig = pq.fakeSign(pqKeys[o], vault.withdrawDigest(owners[o], owners[o], amount, wNonce, deadline));
        vm.prank(owners[o]);
        vault.withdraw(owners[o], amount, deadline, sig);
        withdrawals++;
    }

    function approve(uint256 r) external {
        if (requestIds.length == 0) return;
        uint256 id = requestIds[r % requestIds.length];
        TwinSealVault.Pending memory p = vault.pending(id);
        if (p.status != 1) return;
        bytes32 m = p.mandateId;
        bool wasActive = _active(m);
        // the owner is not fooled: a payment to the stranger or to an agent is never approved
        if (p.payee == stranger || p.payee == agents[0] || p.payee == agents[1]) return;
        bool listed = vault.isPayee(m, p.payee);
        (uint32 vouches, uint32 flags) = sentinel.counts(p.payee);
        vm.prank(owners[ownerOf[m]]);
        vault.approve(id);
        if (vault.pending(id).status == 2) {
            if (!wasActive) _flag("approved a payment of a revoked or expired mandate");
            if (!listed) {
                TwinSealVault.MandateState memory s = vault.mandate(m);
                if (s.openCap == 0 || p.amount > s.openCap) _flag("approved an unlisted payee outside open spending");
                if (flags != 0) _flag("approved a payment to a flagged payee");
                if (sentinel.stanceOf(p.payee, owners[ownerOf[m]]) & 3 != 1) _flag("approving did not vouch for the payee");
                paidOpen++;
            }
            _recordPaid(owners[ownerOf[m]], p.payee, p.ref);
            approvedPaid++;
        }
    }

    /// The owner rejects a held payment to an unlisted payee and flags the payee. On a listed payee it must revert.
    function rejectAndFlag(uint256 r) external {
        if (requestIds.length == 0) return;
        uint256 id = requestIds[r % requestIds.length];
        TwinSealVault.Pending memory p = vault.pending(id);
        if (p.status != 1) return;
        address owner = owners[ownerOf[p.mandateId]];
        bool listed = vault.isPayee(p.mandateId, p.payee);
        vm.prank(owner);
        try vault.rejectAndFlag(id) {
            if (listed) _flag("flagged a payee that is on the mandate's list");
            if (vault.pending(id).status != 3) _flag("rejectAndFlag left the request open");
            if (sentinel.stanceOf(p.payee, owner) & 3 != 2) _flag("rejectAndFlag did not flag the payee");
            flagged++;
        } catch {
            if (!listed) _flag("rejectAndFlag reverted on an unlisted payee");
        }
    }

    /// The owner flags a payee by hand. Only a payee the owner's vault has paid may be flagged.
    function flagPayee(uint256 o, uint256 payeeSel) external {
        o %= 2;
        payeeSel %= 5;
        address payee = payeeSel < 3 ? shops[payeeSel] : payeeSel == 3 ? newcomer : stranger;
        bool paid = vault.hasPaid(owners[o], payee);
        vm.prank(owners[o]);
        try vault.flagPayee(payee) {
            if (!paid) _flag("flagged a payee the owner never paid");
            if (sentinel.stanceOf(payee, owners[o]) & 3 != 2) _flag("flagPayee did not flag the payee");
            flagged++;
        } catch {
            if (paid) _flag("flagPayee reverted for a payee the owner paid");
        }
    }

    function reject(uint256 r) external {
        if (requestIds.length == 0) return;
        uint256 id = requestIds[r % requestIds.length];
        if (vault.pending(id).status != 1) return;
        vm.prank(owners[ownerOf[vault.pending(id).mandateId]]);
        vault.reject(id);
    }

    function revoke(uint256 m) external {
        if (mandateIds.length == 0) return;
        bytes32 id = mandateIds[m % mandateIds.length];
        vm.prank(owners[ownerOf[id]]);
        vault.revoke(id);
    }

    /// The kill switch ends every mandate the owner has; used every time, nothing would ever get paid.
    function revokeAll(uint256 o) external {
        if (o % 4 != 0) return;
        vm.prank(owners[(o / 4) % 2]);
        vault.revokeAll();
    }

    /// Mostly one of the latest mandates (likely still live), sometimes any of them.
    function _pick(uint256 m) internal view returns (bytes32) {
        uint256 n = mandateIds.length;
        if (m % 5 == 0 || n <= 4) return mandateIds[(m / 5) % n];
        return mandateIds[n - 1 - (m / 5) % 4];
    }

    // ================================================================ agents

    /// Mostly a payment the mandate allows (a listed payee, within the per-payment cap), so the paid and held paths
    /// get exercised; otherwise any shop, a stranger or the agent itself, and any amount.
    function pay(uint256 m, uint256 payeeSel, uint128 amount, uint256 refSel) external {
        if (mandateIds.length == 0) return;
        bytes32 id = _pick(m);
        TwinSealVault.MandateState memory s = vault.mandate(id);
        address payee;
        address[] memory listed_ = vault.payees(id);
        if (payeeSel % 10 < (s.openCap > 0 ? 4 : 7) && listed_.length > 0) {
            payee = listed_[(payeeSel / 10) % listed_.length];
            amount = uint128(bound(amount, 1, s.perPaymentCap > 0 ? s.perPaymentCap : 1));
        } else if (payeeSel % 10 < 9 && s.openCap > 0) {
            // open spending: any shop, the newcomer or the stranger, within the open cap
            uint256 k = (payeeSel / 10) % 5;
            payee = k < 3 ? shops[k] : k == 3 ? newcomer : stranger;
            amount = uint128(bound(amount, 1, s.openCap));
        } else {
            payeeSel %= 5;
            payee = payeeSel < 3 ? shops[payeeSel] : payeeSel == 3 ? stranger : s.agent;
            amount = uint128(bound(amount, 0, 4e6));
        }
        _payAndCheck(id, s, payee, amount, _ref(refSel));
    }

    struct Pre {
        bool active;
        bool listed;
        bool isFlagged;
        bool trusted;
        uint256 before;
    }

    function _payAndCheck(bytes32 id, TwinSealVault.MandateState memory s, address payee, uint128 amount, bytes32 ref)
        internal
    {
        Pre memory pre;
        pre.active = _active(id);
        pre.listed = vault.isPayee(id, payee);
        pre.before = vault.pendingCount();
        {
            (uint32 vouches, uint32 flags) = sentinel.counts(payee);
            pre.isFlagged = flags != 0;
            pre.trusted = flags == 0 && vouches >= s.openTrust;
        }

        vm.prank(s.agent);
        (uint8 status, TwinSealVault.Reason why_) = vault.agentPay(id, payee, amount, ref);
        reasonCount[uint8(why_)]++;

        if (status == 0) {
            if (!pre.active) _flag("paid from a revoked or expired mandate");
            if (!pre.listed) {
                if (s.openCap == 0) _flag("paid a payee that isn't on the list");
                if (amount > s.openCap) _flag("paid an unlisted payee more than the open cap");
                if (!pre.trusted) _flag("paid an unlisted payee that too few owners vouch for, without asking");
                paidOpen++;
            }
            if (amount == 0 || amount > s.perPaymentCap) _flag("paid outside the per-payment cap");
            if (amount > s.approvalThreshold) _flag("paid above the approval threshold without approval");
            _recordPaid(s.owner, payee, ref);
            paidNow++;
        } else if (status == 1) {
            held++;
            if (!pre.active) _flag("held a payment the mandate doesn't allow");
            if (pre.listed) {
                if (amount <= s.approvalThreshold) _flag("held a payment below the approval threshold");
            } else {
                if (s.openCap == 0 || amount > s.openCap) _flag("held a payment the mandate doesn't allow");
                if (pre.isFlagged) _flag("held a payment to a flagged payee");
                if (pre.trusted && amount <= s.approvalThreshold) _flag("held a payment it should have paid");
                heldOpen++;
            }
            requestIds.push(pre.before + 1);
        } else {
            refused++;
            if (why_ == TwinSealVault.Reason.FlaggedPayee && (pre.listed || !pre.isFlagged)) {
                _flag("refused as flagged a payee that isn't");
            }
            if (
                (why_ == TwinSealVault.Reason.PayeeNotAllowed || why_ == TwinSealVault.Reason.FlaggedPayee
                        || why_ == TwinSealVault.Reason.OverOpenCap) && sentinel.stanceOf(payee, s.owner) & 4 == 0
            ) _flag("a refused payee was not recorded as attempted");
        }
    }

    function cancel(uint256 r) external {
        if (requestIds.length == 0) return;
        uint256 id = requestIds[r % requestIds.length];
        TwinSealVault.Pending memory p = vault.pending(id);
        if (p.status != 1) return;
        vm.prank(vault.mandate(p.mandateId).agent);
        vault.cancel(id);
    }

    // ================================================================ anyone

    /// A token transfer straight to the vault: the Grok "gift". It must credit nobody and grant nothing.
    function gift(uint128 amount) external {
        amount = uint128(bound(amount, 1, 5e6));
        vm.prank(funder);
        token.transfer(address(vault), amount);
        ghostGifts += amount;
    }

    function expire(uint256 r) external {
        if (requestIds.length == 0) return;
        uint256 id = requestIds[r % requestIds.length];
        if (vault.pending(id).status != 1) return;
        vm.prank(stranger);
        try vault.expire(id) {
            if (_active(vault.pending(id).mandateId)) _flag("expired a request of a live mandate");
        } catch {}
    }

    function warp(uint32 secs) external {
        // mostly short steps, so mandates live long enough to be used; sometimes past a day or an expiry
        vm.warp(block.timestamp + (secs % 4 == 0 ? bound(secs, 0, 36 hours) : bound(secs, 0, 2 hours)));
    }

    // ================================================================ the attacker

    /// Everything that grants power or moves money, tried by someone who is neither the owner nor the agent.
    /// None of it may succeed.
    function attack(uint256 what, uint256 sel) external {
        what %= 6;
        if (what == 0 && mandateIds.length > 0) {
            bytes32 id = mandateIds[sel % mandateIds.length];
            vm.prank(stranger);
            try vault.agentPay(id, stranger, 1, bytes32(0)) {
                _flag("a stranger called agentPay");
            } catch {}
        } else if ((what == 1 || what == 2 || what == 3) && requestIds.length > 0) {
            uint256 id = requestIds[sel % requestIds.length];
            vm.prank(stranger);
            if (what == 1) {
                try vault.approve(id) {
                    _flag("a stranger approved a held payment");
                } catch {}
            } else if (what == 2) {
                try vault.reject(id) {
                    _flag("a stranger rejected a held payment");
                } catch {}
                vm.prank(stranger);
                try vault.rejectAndFlag(id) {
                    _flag("a stranger flagged a held payment");
                } catch {}
                vm.prank(stranger);
                try vault.flagPayee(shops[sel % 3]) {
                    _flag("a stranger flagged a payee it never paid");
                } catch {}
            } else {
                try vault.cancel(id) {
                    _flag("a stranger cancelled a held payment");
                } catch {}
            }
        } else if (what == 4) {
            // withdraw the owner's balance: the stranger has no post-quantum key, and the owner's signature names the owner
            uint256 o = sel % 2;
            (uint128 balance,, uint64 wNonce,,) = vault.account(owners[o]);
            uint64 deadline = uint64(block.timestamp + 1 hours);
            bytes32 d = vault.withdrawDigest(owners[o], stranger, balance, wNonce, deadline);
            bytes memory ownerSig = pq.fakeSign(pqKeys[o], d);
            vm.prank(stranger);
            try vault.withdraw(stranger, balance, deadline, ownerSig) {
                _flag("a stranger withdrew");
            } catch {}
        } else if (what == 5) {
            // a mandate for an owner, signed with the stranger's own keys
            uint256 o = sel % 2;
            address[] memory payees = new address[](1);
            payees[0] = stranger;
            (, uint64 nonce,,,) = vault.account(owners[o]);
            TwinSealVault.Mandate memory m = TwinSealVault.Mandate({
                owner: owners[o],
                agent: stranger,
                payeesHash: keccak256(abi.encodePacked(payees)),
                perPaymentCap: type(uint128).max,
                dailyCap: type(uint128).max,
                totalCap: type(uint128).max,
                approvalThreshold: type(uint128).max,
                openCap: type(uint128).max,
                openDailyCap: type(uint128).max,
                openTrust: 1,
                validUntil: uint64(block.timestamp + 365 days),
                nonce: nonce
            });
            bytes32 d = vault.mandateDigest(m);
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(strangerKey, d);
            try vault.createMandate(m, payees, abi.encodePacked(r, s, v), pq.fakeSign("stranger-pq", d)) {
                _flag("a mandate signed by a stranger was accepted");
            } catch {}
        }
    }
}

contract TwinSealVaultInvariantTest is Test {
    VaultHandler h;
    TwinSealVault vault;
    MockUSD8 token;

    function setUp() public {
        h = new VaultHandler();
        vault = h.vault();
        token = h.token();
        bytes4[] memory s = new bytes4[](19);
        s[0] = VaultHandler.createMandate.selector;
        s[1] = VaultHandler.deposit.selector;
        s[2] = VaultHandler.withdraw.selector;
        s[3] = VaultHandler.approve.selector;
        s[4] = VaultHandler.reject.selector;
        s[5] = VaultHandler.revoke.selector;
        s[6] = VaultHandler.revokeAll.selector;
        s[7] = VaultHandler.pay.selector;
        s[8] = VaultHandler.cancel.selector;
        s[9] = VaultHandler.gift.selector;
        s[10] = VaultHandler.expire.selector;
        s[11] = VaultHandler.warp.selector;
        s[12] = VaultHandler.attack.selector;
        // paying is what agents do most, and every payment needs a mandate: weigh both up
        s[13] = VaultHandler.pay.selector;
        s[14] = VaultHandler.pay.selector;
        s[15] = VaultHandler.createMandate.selector;
        s[16] = VaultHandler.rejectAndFlag.selector;
        s[17] = VaultHandler.pay.selector;
        s[18] = VaultHandler.flagPayee.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: s}));
        targetContract(address(h));
    }

    /// The vault holds exactly what the owners' balances say, plus gifts that credited nobody.
    function invariant_vaultIsSolvent() public view {
        (uint128 a,,,,) = vault.account(h.owners(0));
        (uint128 b,,,,) = vault.account(h.owners(1));
        assertEq(token.balanceOf(address(vault)), uint256(a) + b + h.ghostGifts(), "vault balance != owners' balances + gifts");
    }

    /// Money leaves only to listed shops and to payees an owner approved (or back to its owner), and every token
    /// they hold was spent by a mandate. The stranger is never approved, so it never receives anything.
    function invariant_moneyGoesOnlyToShops() public view {
        assertEq(token.balanceOf(h.stranger()), 0, "a stranger received tokens");
        assertEq(token.balanceOf(h.agents(0)) + token.balanceOf(h.agents(1)), 0, "an agent received tokens");
        uint256 spent;
        for (uint256 i = 0; i < h.mandateCount(); i++) spent += vault.mandate(h.mandateIds(i)).spentTotal;
        uint256 received = token.balanceOf(h.shops(0)) + token.balanceOf(h.shops(1)) + token.balanceOf(h.shops(2))
            + token.balanceOf(h.newcomer());
        assertEq(received, spent, "shops received != what mandates spent");
    }

    /// No mandate ever spends past its caps, and its approval queue is never longer than MAX_HELD.
    function invariant_capsHold() public view {
        for (uint256 i = 0; i < h.mandateCount(); i++) {
            TwinSealVault.MandateState memory s = vault.mandate(h.mandateIds(i));
            assertLe(s.spentTotal, s.totalCap, "spent past the total cap");
            assertLe(s.spentToday, s.dailyCap, "spent past the daily cap");
            assertLe(s.spentOpenToday, s.openDailyCap, "spent past the open daily cap");
            assertLe(s.spentOpenToday, s.spentToday, "open spending is more than all spending");
            assertLe(s.held, vault.MAX_HELD(), "more held payments than MAX_HELD");
        }
    }

    /// Each mandate's `held` counter equals the requests of that mandate still waiting, and every waiting
    /// request with a ref keeps that ref reserved.
    function invariant_queueIsConsistent() public view {
        for (uint256 i = 0; i < h.mandateCount(); i++) {
            bytes32 id = h.mandateIds(i);
            uint256 waiting;
            for (uint256 j = 0; j < h.requestCount(); j++) {
                TwinSealVault.Pending memory p = vault.pending(h.requestIds(j));
                if (p.mandateId != id || p.status != 1) continue;
                waiting++;
                if (p.ref != bytes32(0)) {
                    assertEq(vault.refState(vault.mandate(id).owner, p.payee, p.ref), 1, "a waiting request lost its ref");
                }
            }
            assertEq(vault.mandate(id).held, waiting, "held != waiting requests");
        }
    }

    /// A paid ref stays paid, and no ref was paid twice to the same payee.
    function invariant_refsArePaidOnce() public view {
        for (uint256 i = 0; i < h.paidRefKeyCount(); i++) {
            bytes32 k = h.paidRefKeys(i);
            assertEq(h.paidRefCount(k), 1, "a ref was paid twice");
            assertEq(vault.refState(h.paidRefOwner(k), h.paidRefPayee(k), h.paidRefRef(k)), 2, "a paid ref isn't marked paid");
        }
    }

    /// Every (owner, shop, ref) the handler can produce is in exactly the state its history says: paid (2) if a
    /// payment carried it, reserved (1) if a request with it is waiting, free (0) otherwise. So a rejected,
    /// cancelled or expired request always gives its ref back, and nothing else frees or reserves one.
    function invariant_refStateMatchesHistory() public view {
        for (uint256 o = 0; o < 2; o++) {
            for (uint256 p = 0; p < 3; p++) {
                for (uint256 r = 1; r < 5; r++) {
                    address owner = h.owners(o);
                    address payee = h.shops(p);
                    bytes32 ref = keccak256(abi.encode("invoice", r));
                    uint8 expected = h.paidRefCount(keccak256(abi.encode(owner, payee, ref))) > 0 ? 2 : _waiting(owner, payee, ref) ? 1 : 0;
                    assertEq(vault.refState(owner, payee, ref), expected, "refState doesn't match what happened");
                }
            }
        }
    }

    function _waiting(address owner, address payee, bytes32 ref) internal view returns (bool) {
        for (uint256 j = 0; j < h.requestCount(); j++) {
            TwinSealVault.Pending memory q = vault.pending(h.requestIds(j));
            if (q.status == 1 && q.payee == payee && q.ref == ref && vault.mandate(q.mandateId).owner == owner) return true;
        }
        return false;
    }

    /// The Sentinel's counts are exactly the owners' stances: each owner counts once, as a vouch or as a flag,
    /// never both, and nobody but the two owners is counted.
    function invariant_sentinelCountsMatchStances() public view {
        Sentinel sentinel = h.sentinel();
        address[5] memory payees = [h.shops(0), h.shops(1), h.shops(2), h.newcomer(), h.stranger()];
        for (uint256 i = 0; i < payees.length; i++) {
            uint256 vouches;
            uint256 flags;
            uint256 attempts;
            for (uint256 o = 0; o < 2; o++) {
                uint8 st = sentinel.stanceOf(payees[i], h.owners(o));
                assertTrue(st & 3 != 3, "an owner both vouches and flags");
                if (st & 1 != 0) vouches++;
                if (st & 2 != 0) flags++;
                if (st & 4 != 0) attempts++;
            }
            Sentinel.Record memory r = sentinel.record(payees[i]);
            assertEq(r.vouches, vouches, "vouches != owners who vouch");
            assertEq(r.flags, flags, "flags != owners who flag");
            assertEq(r.attempts, attempts, "attempts != owners whose agent was refused");
        }
        assertEq(sentinel.record(h.stranger()).vouches, 0, "somebody vouched for the stranger");
    }

    /// Printed with `forge test -vv`: how often a run reached the open-spending paths.
    function afterInvariant() public view {
        console2.log("open payments paid / held / payees flagged", h.paidOpen(), h.heldOpen(), h.flagged());
    }

    /// Nothing the handler checks along the way went wrong: no payment outside the rules, no stranger succeeding.
    function invariant_noBreach() public view {
        assertFalse(h.breach(), h.why());
    }
}

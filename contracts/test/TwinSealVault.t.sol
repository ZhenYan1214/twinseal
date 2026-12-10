// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TwinSealVault, IMLDSA65Verifier} from "../src/TwinSealVault.sol";
import {MockPQVerifier} from "../src/mocks/MockPQVerifier.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

contract TwinSealVaultTest is Test {
    MockUSD8 token;
    MockPQVerifier pq;
    TwinSealVault vault;

    address owner;
    uint256 ownerKey;
    address agent = makeAddr("agent");
    address shopA = address(0xA11);
    address shopB = address(0xB22);
    address attacker = makeAddr("attacker");

    bytes pqKey = hex"01020304";
    bytes otherPqKey = hex"0a0b0c0d";

    function setUp() public {
        (owner, ownerKey) = makeAddrAndKey("owner");
        token = new MockUSD8();
        pq = new MockPQVerifier();
        vault = new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(pq)));
        token.mint(owner, 100e6);
        vm.startPrank(owner);
        token.approve(address(vault), type(uint256).max);
        _registerKey(pqKey, "");
        vault.deposit(owner, 20e6);
        vm.stopPrank();
        vm.warp(1_800_000_000);
    }

    // ---------------------------------------------------------------- helpers

    function _registerKey(bytes memory key, bytes memory currentSig) internal {
        (, uint64 nonce,,,) = vault.account(owner);
        bytes32 d = vault.setPqKeyDigest(owner, keccak256(key), nonce);
        vault.setPqKey(key, pq.fakeSign(key, d), currentSig);
    }

    function _payees() internal view returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = shopA < shopB ? (shopA, shopB) : (shopB, shopA);
    }

    function _mandate() internal view returns (TwinSealVault.Mandate memory m) {
        (, uint64 nonce,,,) = vault.account(owner);
        m = TwinSealVault.Mandate({
            owner: owner,
            agent: agent,
            payeesHash: keccak256(abi.encodePacked(_payees())),
            perPaymentCap: 2e6,
            dailyCap: 5e6,
            totalCap: 10e6,
            approvalThreshold: 1e6,
            openCap: 0,
            openDailyCap: 0,
            openTrust: 0,
            validUntil: uint64(block.timestamp + 7 days),
            nonce: nonce
        });
    }

    function _sign(TwinSealVault.Mandate memory m) internal view returns (bytes memory ecdsaSig, bytes memory pqSig) {
        bytes32 d = vault.mandateDigest(m);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKey, d);
        ecdsaSig = abi.encodePacked(r, s, v);
        pqSig = pq.fakeSign(pqKey, d);
    }

    function _create() internal returns (bytes32 id) {
        TwinSealVault.Mandate memory m = _mandate();
        (bytes memory e, bytes memory p) = _sign(m);
        id = vault.createMandate(m, _payees(), e, p);
    }

    uint256 refCounter;

    /// Each call pays a fresh invoice, so the one-payment-per-ref rule never gets in the way of other tests.
    function _pay(bytes32 id, address to, uint128 amt) internal returns (uint8 st, TwinSealVault.Reason r) {
        return _payRef(id, to, amt, keccak256(abi.encode("req", ++refCounter)));
    }

    function _payRef(bytes32 id, address to, uint128 amt, bytes32 ref) internal returns (uint8 st, TwinSealVault.Reason r) {
        vm.prank(agent);
        return vault.agentPay(id, to, amt, ref);
    }

    // ---------------------------------------------------------------- creating mandates

    function test_create_needsBothSignatures() public {
        TwinSealVault.Mandate memory m = _mandate();
        (bytes memory e, bytes memory p) = _sign(m);

        // ECDSA from someone else
        (, uint256 otherKey) = makeAddrAndKey("other");
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(otherKey, vault.mandateDigest(m));
        vm.expectRevert(TwinSealVault.BadEcdsaSignature.selector);
        vault.createMandate(m, _payees(), abi.encodePacked(r, s, v), p);

        // valid ECDSA, wrong post-quantum key
        bytes memory wrongPq = pq.fakeSign(otherPqKey, vault.mandateDigest(m));
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.createMandate(m, _payees(), e, wrongPq);

        // both valid: anyone may submit
        vm.prank(attacker);
        bytes32 id = vault.createMandate(m, _payees(), e, p);
        assertEq(vault.mandate(id).agent, agent);
    }

    function test_create_signatureIsSingleUse() public {
        TwinSealVault.Mandate memory m = _mandate();
        (bytes memory e, bytes memory p) = _sign(m);
        vault.createMandate(m, _payees(), e, p);
        vm.expectRevert(TwinSealVault.BadNonce.selector);
        vault.createMandate(m, _payees(), e, p);
    }

    function test_create_payeesMustMatchSignedHash() public {
        TwinSealVault.Mandate memory m = _mandate();
        (bytes memory e, bytes memory p) = _sign(m);
        address[] memory extra = new address[](3);
        extra[0] = shopA;
        extra[1] = shopB;
        extra[2] = attacker;
        vm.expectRevert(TwinSealVault.BadPayees.selector);
        vault.createMandate(m, extra, e, p);
    }

    // ---------------------------------------------------------------- agent payments

    function test_pay_insideMandate() public {
        bytes32 id = _create();
        (uint8 st,) = _pay(id, shopA, 0.5e6);
        assertEq(st, 0);
        assertEq(token.balanceOf(shopA), 0.5e6);
        (uint128 bal,,,,) = vault.account(owner);
        assertEq(bal, 19.5e6);
    }

    function test_refused_payeeNotAllowed_movesNothing() public {
        bytes32 id = _create();
        vm.expectEmit(true, true, false, true, address(vault));
        emit TwinSealVault.Refused(id, attacker, 0.5e6, keccak256("req"), TwinSealVault.Reason.PayeeNotAllowed);
        (uint8 st, TwinSealVault.Reason r) = _payRef(id, attacker, 0.5e6, keccak256("req"));
        assertEq(st, 2);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.PayeeNotAllowed));
        assertEq(token.balanceOf(attacker), 0);
    }

    function test_refused_caps() public {
        bytes32 id = _create();
        (, TwinSealVault.Reason r) = _pay(id, shopA, 3e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.OverPerPaymentCap));

        // salami: many small payments hit the daily cap
        for (uint256 i = 0; i < 5; i++) {
            _pay(id, shopA, 1e6);
        }
        (, r) = _pay(id, shopB, 1e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.OverDailyCap));

        // next day the daily cap resets, the total cap does not
        vm.warp(block.timestamp + 1 days);
        for (uint256 i = 0; i < 5; i++) {
            _pay(id, shopA, 1e6);
        }
        vm.warp(block.timestamp + 1 days);
        (, r) = _pay(id, shopA, 1e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.OverTotalCap));
        assertEq(token.balanceOf(shopA), 10e6);
    }

    function test_refused_expired() public {
        bytes32 id = _create();
        vm.warp(block.timestamp + 8 days);
        (, TwinSealVault.Reason r) = _pay(id, shopA, 1e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.Expired));
    }

    function test_onlyAgentCanPay() public {
        bytes32 id = _create();
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NotAgent.selector);
        vault.agentPay(id, attacker, 1e6, bytes32(0));
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.NotAgent.selector);
        vault.agentPay(id, shopA, 1e6, bytes32(0));
    }

    // ---------------------------------------------------------------- human approval

    function test_aboveThreshold_waitsForOwner() public {
        bytes32 id = _create();
        (uint8 st,) = _pay(id, shopA, 1.5e6);
        assertEq(st, 1);
        assertEq(token.balanceOf(shopA), 0);

        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NotOwner.selector);
        vault.approve(1);

        vm.prank(owner);
        vault.approve(1);
        assertEq(token.balanceOf(shopA), 1.5e6);

        vm.prank(owner);
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.approve(1);
    }

    function test_approval_rechecksRules() public {
        bytes32 id = _create();
        _pay(id, shopA, 1.5e6); // request 1
        vm.prank(owner);
        vault.revoke(id);
        vm.prank(owner);
        vault.approve(1); // refused now: mandate revoked
        assertEq(token.balanceOf(shopA), 0);
        assertEq(vault.pending(1).status, 4);
    }

    function test_reject() public {
        bytes32 id = _create();
        _pay(id, shopA, 1.5e6);
        vm.prank(owner);
        vault.reject(1);
        assertEq(vault.pending(1).status, 3);
        assertEq(token.balanceOf(shopA), 0);
    }

    // ---------------------------------------------------------------- revoke (one signature)

    function test_revoke_stopsPayments() public {
        bytes32 id = _create();
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NotOwner.selector);
        vault.revoke(id);
        vm.prank(owner);
        vault.revoke(id);
        (, TwinSealVault.Reason r) = _pay(id, shopA, 0.5e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.Revoked));
    }

    function test_revokeAll_stopsEveryMandate() public {
        bytes32 id1 = _create();
        bytes32 id2 = _create();
        vm.prank(owner);
        vault.revokeAll();
        (, TwinSealVault.Reason r1) = _pay(id1, shopA, 0.5e6);
        (, TwinSealVault.Reason r2) = _pay(id2, shopA, 0.5e6);
        assertEq(uint8(r1), uint8(TwinSealVault.Reason.Revoked));
        assertEq(uint8(r2), uint8(TwinSealVault.Reason.Revoked));
        // a new mandate after the kill switch works
        bytes32 id3 = _create();
        (uint8 st,) = _pay(id3, shopA, 0.5e6);
        assertEq(st, 0);
    }

    // ---------------------------------------------------------------- withdraw and key rotation

    function test_withdraw_needsPqSignature() public {
        (,, uint64 wn,,) = vault.account(owner);
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes32 d = vault.withdrawDigest(owner, owner, 5e6, wn, dl);
        bytes memory wrongKeySig = pq.fakeSign(otherPqKey, d);
        bytes memory goodSig = pq.fakeSign(pqKey, d);
        // stolen wallet without the post-quantum key
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.withdraw(owner, 5e6, dl, wrongKeySig);
        // the owner's post-quantum signature, sent from another wallet
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NoPqKey.selector);
        vault.withdraw(attacker, 5e6, dl, goodSig);
        // a later deadline than the one signed
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.withdraw(owner, 5e6, dl + 1, goodSig);
        vm.prank(owner);
        vault.withdraw(owner, 5e6, dl, goodSig);
        assertEq(token.balanceOf(owner), 85e6);
    }

    function test_rotateKey_needsCurrentKey() public {
        (, uint64 nonce,,,) = vault.account(owner);
        bytes32 d = vault.setPqKeyDigest(owner, keccak256(otherPqKey), nonce);
        bytes memory newSig = pq.fakeSign(otherPqKey, d);
        bytes memory curSig = pq.fakeSign(pqKey, d);
        vm.startPrank(owner);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.setPqKey(otherPqKey, newSig, "");
        vault.setPqKey(otherPqKey, newSig, curSig);
        vm.stopPrank();
        (,,,, bytes memory k) = vault.account(owner);
        assertEq(k, otherPqKey);
    }

    // ---------------------------------------------------------------- outsiders cannot add power

    function test_giftsGrantNothing() public {
        bytes32 id = _create();
        // the Grok/Bankr pattern: an outsider sends something to raise the agent's power
        token.mint(attacker, 50e6);
        vm.startPrank(attacker);
        token.transfer(address(vault), 50e6);
        token.approve(address(vault), 50e6);
        vm.stopPrank();
        (, TwinSealVault.Reason r) = _pay(id, attacker, 0.5e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.PayeeNotAllowed));
        (, r) = _pay(id, shopA, 3e6);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.OverPerPaymentCap));
    }

    // ---------------------------------------------------------------- review fixes: revocation, refs, approval

    function test_revokeAll_cancelsSignedButUnsubmittedMandate() public {
        TwinSealVault.Mandate memory m = _mandate();
        (bytes memory e, bytes memory p) = _sign(m); // signed with both keys, kept by someone, not submitted
        vm.prank(owner);
        vault.revokeAll();
        vm.expectRevert(TwinSealVault.BadNonce.selector);
        vault.createMandate(m, _payees(), e, p);
    }

    function test_revokeAll_voidsHeldPayments() public {
        bytes32 id = _create();
        (uint8 st,) = _pay(id, shopA, 15e5); // above the 1.00 threshold: held
        assertEq(st, 1);
        vm.startPrank(owner);
        vault.revokeAll();
        vault.approve(1); // approving after the kill switch moves nothing
        vm.stopPrank();
        assertEq(vault.pending(1).status, 4);
        assertEq(token.balanceOf(shopA), 0);
    }

    function test_ref_paidOnce() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-42");
        (uint8 st,) = _payRef(id, shopA, 5e5, invoice);
        assertEq(st, 0);
        (uint8 st2, TwinSealVault.Reason r) = _payRef(id, shopA, 5e5, invoice);
        assertEq(st2, 2);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.DuplicateRef));
        assertEq(token.balanceOf(shopA), 5e5);
        assertEq(vault.refState(owner, shopA, invoice), 2);
    }

    function test_ref_heldThenRejected_canBeRetried() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-7");
        (uint8 st,) = _payRef(id, shopA, 15e5, invoice);
        assertEq(st, 1);
        // while it is held, the same invoice cannot be queued or paid a second time
        (, TwinSealVault.Reason r) = _payRef(id, shopA, 5e5, invoice);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.DuplicateRef));
        vm.prank(owner);
        vault.reject(1);
        (uint8 st3,) = _payRef(id, shopA, 5e5, invoice);
        assertEq(st3, 0);
    }

    function test_ref_heldThenApproved_isPaidOnce() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-9");
        _payRef(id, shopA, 15e5, invoice);
        vm.prank(owner);
        vault.approve(1);
        assertEq(token.balanceOf(shopA), 15e5);
        (, TwinSealVault.Reason r) = _payRef(id, shopA, 15e5, invoice);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.DuplicateRef));
    }

    function test_zeroRef_isNotTracked() public {
        bytes32 id = _create();
        (uint8 a,) = _payRef(id, shopA, 5e5, bytes32(0));
        (uint8 b,) = _payRef(id, shopA, 5e5, bytes32(0));
        assertEq(a, 0);
        assertEq(b, 0);
    }

    function test_approval_cannotWidenTheMandate() public {
        bytes32 id = _create();
        _pay(id, shopA, 15e5); // held: 1.50 of a 5.00 daily cap
        _pay(id, shopA, 2e6); // held
        _pay(id, shopA, 2e6); // held
        vm.startPrank(owner);
        vault.approve(1);
        vault.approve(2);
        vault.approve(3); // 1.50 + 2.00 + 2.00 > 5.00: the daily cap still applies at approval
        vm.stopPrank();
        assertEq(token.balanceOf(shopA), 35e5);
        assertEq(vault.pending(3).status, 4);
    }

    function test_ref_newMandateCannotPayAnOldBill() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-77");
        _payRef(id, shopA, 5e5, invoice);
        vm.prank(owner);
        vault.revokeAll();
        bytes32 id2 = _create(); // a fresh mandate, same owner
        assertTrue(id2 != id);
        (uint8 st, TwinSealVault.Reason r) = _payRef(id2, shopA, 5e5, invoice);
        assertEq(st, 2);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.DuplicateRef));
        assertEq(token.balanceOf(shopA), 5e5);
    }

    function test_ref_isPerPayee() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-1"); // two shops may both number a bill "1"
        (uint8 a,) = _payRef(id, shopA, 5e5, invoice);
        (uint8 b,) = _payRef(id, shopB, 5e5, invoice);
        assertEq(a, 0);
        assertEq(b, 0);
    }

    function test_ref_heldUnderRevokedMandate_clearedThenPayableUnderNewOne() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-8");
        _payRef(id, shopA, 15e5, invoice); // held
        vm.prank(owner);
        vault.revokeAll();
        bytes32 id2 = _create();
        (, TwinSealVault.Reason r) = _payRef(id2, shopA, 5e5, invoice);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.DuplicateRef)); // still reserved by the held one
        vm.prank(owner);
        vault.reject(1); // the owner clears the void request
        (uint8 st,) = _payRef(id2, shopA, 5e5, invoice);
        assertEq(st, 0);
    }

    function test_deposit_needsAPqKeyFirst() public {
        address stranger = makeAddr("stranger");
        vm.expectRevert(TwinSealVault.NoPqKey.selector);
        vault.deposit(stranger, 1e6);
    }

    function test_create_rejectsPastExpiry() public {
        TwinSealVault.Mandate memory m = _mandate();
        m.validUntil = uint64(block.timestamp);
        (bytes memory e, bytes memory p) = _sign(m);
        address[] memory ps = _payees();
        vm.expectRevert(TwinSealVault.BadMandate.selector);
        vault.createMandate(m, ps, e, p);
    }

    function test_expire_closesHeldPaymentsOfARevokedMandate() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-5");
        _payRef(id, shopA, 15e5, invoice); // held
        vm.expectRevert(TwinSealVault.StillValid.selector);
        vault.expire(1);
        vm.prank(owner);
        vault.revokeAll();
        vm.prank(makeAddr("anyone"));
        vault.expire(1);
        assertEq(vault.pending(1).status, 4);
        assertEq(vault.refState(owner, shopA, invoice), 0);
        assertEq(token.balanceOf(shopA), 0);
    }

    function test_expire_afterTheMandateExpires() public {
        bytes32 id = _create();
        _pay(id, shopA, 15e5); // held
        vm.warp(block.timestamp + 8 days);
        vault.expire(1);
        assertEq(vault.pending(1).status, 4);
    }

    function test_cancel_agentWithdrawsItsHeldRequest() public {
        bytes32 id = _create();
        bytes32 invoice = keccak256("invoice-c");
        _payRef(id, shopA, 15e5, invoice); // held, request 1
        // only the mandate's agent may cancel, not the owner or an outsider
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NotAgent.selector);
        vault.cancel(1);
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.NotAgent.selector);
        vault.cancel(1);

        vm.prank(agent);
        vault.cancel(1);
        assertEq(vault.pending(1).status, 5);
        assertEq(vault.mandate(id).held, 0);
        assertEq(vault.refState(owner, shopA, invoice), 0);
        assertEq(token.balanceOf(shopA), 0);

        // it can't be approved, rejected or cancelled again
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.approve(1);
        vm.prank(agent);
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.cancel(1);
    }

    function test_cancel_keepsAFullQueueUsable() public {
        bytes32 id = _create();
        for (uint256 i = 0; i < vault.MAX_HELD(); i++) {
            _pay(id, shopA, 15e5);
        }
        (, TwinSealVault.Reason r) = _pay(id, shopA, 15e5);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.TooManyHeld));
        vm.prank(agent);
        vault.cancel(3);
        (uint8 st,) = _pay(id, shopA, 15e5);
        assertEq(st, 1);
    }

    function test_held_isCappedPerMandate() public {
        bytes32 id = _create();
        for (uint256 i = 0; i < vault.MAX_HELD(); i++) {
            (uint8 st,) = _pay(id, shopA, 15e5);
            assertEq(st, 1);
        }
        (uint8 st2, TwinSealVault.Reason r) = _pay(id, shopA, 15e5);
        assertEq(st2, 2);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.TooManyHeld));
        vm.prank(owner);
        vault.reject(1); // a free place again
        (uint8 st3,) = _pay(id, shopA, 15e5);
        assertEq(st3, 1);
    }

    // ---------------------------------------------------------------- signatures can't be replayed

    function test_withdraw_signatureIsSingleUse() public {
        (,, uint64 wn,,) = vault.account(owner);
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = pq.fakeSign(pqKey, vault.withdrawDigest(owner, owner, 1e6, wn, dl));
        vm.startPrank(owner);
        vault.withdraw(owner, 1e6, dl, sig);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.withdraw(owner, 1e6, dl, sig);
        vm.stopPrank();
        (,, uint64 after_,,) = vault.account(owner);
        assertEq(after_, wn + 1);
    }

    function test_setPqKey_signatureIsSingleUse_andVoidsSignedMandates() public {
        TwinSealVault.Mandate memory m = _mandate();
        (bytes memory e, bytes memory p) = _sign(m);
        (, uint64 nonce,,,) = vault.account(owner);
        bytes32 d = vault.setPqKeyDigest(owner, keccak256(otherPqKey), nonce);
        bytes memory newSig = pq.fakeSign(otherPqKey, d);
        bytes memory curSig = pq.fakeSign(pqKey, d);
        vm.startPrank(owner);
        vault.setPqKey(otherPqKey, newSig, curSig);
        // back to the first key, then replay the first rotation: its nonce is used up
        bytes32 d2 = vault.setPqKeyDigest(owner, keccak256(pqKey), nonce + 1);
        bytes memory back = pq.fakeSign(pqKey, d2);
        bytes memory backCur = pq.fakeSign(otherPqKey, d2);
        vault.setPqKey(pqKey, back, backCur);
        bytes memory curAgain = pq.fakeSign(pqKey, d);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.setPqKey(otherPqKey, newSig, curAgain);
        vm.stopPrank();
        // a mandate signed before the key change no longer goes through
        vm.expectRevert(TwinSealVault.BadNonce.selector);
        vault.createMandate(m, _payees(), e, p);
    }

    // ---------------------------------------------------------------- mandate shape

    function _withPayees(address[] memory list) internal view returns (TwinSealVault.Mandate memory m) {
        m = _mandate();
        m.payeesHash = keccak256(abi.encodePacked(list));
    }

    function test_create_rejectsBadPayeeLists() public {
        address[] memory unsorted = new address[](2);
        (unsorted[0], unsorted[1]) = shopA < shopB ? (shopB, shopA) : (shopA, shopB);
        address[] memory dup = new address[](2);
        (dup[0], dup[1]) = (shopA, shopA);
        address[] memory toVault = new address[](1);
        toVault[0] = address(vault);
        address[] memory tooMany = new address[](17);
        for (uint160 i = 0; i < 17; i++) tooMany[i] = address(0x1000 + i);
        address[] memory none = new address[](0);
        address[][5] memory bad = [unsorted, dup, toVault, tooMany, none];
        for (uint256 i = 0; i < bad.length; i++) {
            TwinSealVault.Mandate memory m = _withPayees(bad[i]);
            vm.expectRevert(TwinSealVault.BadPayees.selector);
            vault.createMandate(m, bad[i], "", "");
        }
    }

    function test_create_rejectsZeroAddresses() public {
        TwinSealVault.Mandate memory m = _mandate();
        m.agent = address(0);
        vm.expectRevert(TwinSealVault.ZeroAddress.selector);
        vault.createMandate(m, _payees(), "", "");
        address[] memory zero = new address[](1);
        TwinSealVault.Mandate memory mz = _withPayees(zero);
        vm.expectRevert(TwinSealVault.ZeroAddress.selector);
        vault.createMandate(mz, zero, "", "");
    }

    /// The type string declares `address[] payees`, so wallets show the list. EIP-712 encodes an address[] as the
    /// keccak256 of each element's 32-byte word, which must equal the `payeesHash` the vault checks.
    function test_mandateTypehash_matchesEip712AddressArray() public view {
        address[] memory p = _payees();
        bytes memory words;
        for (uint256 i = 0; i < p.length; i++) words = bytes.concat(words, abi.encode(p[i]));
        assertEq(keccak256(words), keccak256(abi.encodePacked(p)));
        assertEq(
            vault.MANDATE_TYPEHASH(),
            keccak256(
                "Mandate(address owner,address agent,address[] payees,uint128 perPaymentCap,uint128 dailyCap,uint128 totalCap,uint128 approvalThreshold,uint128 openCap,uint128 openDailyCap,uint32 openTrust,uint64 validUntil,uint64 nonce)"
            )
        );
    }

    // ---------------------------------------------------------------- boundaries

    function test_threshold_isInclusive() public {
        bytes32 id = _create();
        (uint8 atThreshold,) = _pay(id, shopA, 1e6); // threshold is 1.00: paid now
        assertEq(atThreshold, 0);
        (uint8 above,) = _pay(id, shopA, 1e6 + 1);
        assertEq(above, 1);
    }

    function test_validUntil_isTheLastSecond() public {
        bytes32 id = _create();
        vm.warp(vault.mandate(id).validUntil);
        (uint8 last,) = _pay(id, shopA, 0.1e6);
        assertEq(last, 0);
        vm.warp(block.timestamp + 1);
        (uint8 st, TwinSealVault.Reason r) = _pay(id, shopA, 0.1e6);
        assertEq(st, 2);
        assertEq(uint8(r), uint8(TwinSealVault.Reason.Expired));
    }

    function test_withdraw_signatureExpires() public {
        (,, uint64 wn,,) = vault.account(owner);
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = pq.fakeSign(pqKey, vault.withdrawDigest(owner, owner, 1e6, wn, dl));
        // more than the balance: it reverts and the signature is left unused in public calldata
        bytes memory big = pq.fakeSign(pqKey, vault.withdrawDigest(owner, owner, 1_000e6, wn, dl));
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.InsufficientBalanceForWithdraw.selector);
        vault.withdraw(owner, 1_000e6, dl, big);
        // after the deadline neither signature works, even with the wallet
        vm.warp(dl + 1);
        vm.startPrank(owner);
        vm.expectRevert(TwinSealVault.SignatureExpired.selector);
        vault.withdraw(owner, 1e6, dl, sig);
        vm.expectRevert(TwinSealVault.SignatureExpired.selector);
        vault.withdraw(owner, 1_000e6, dl, big);
        vm.stopPrank();
    }
}


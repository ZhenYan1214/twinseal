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
        vault.deposit(owner, 20e6);
        _registerKey(pqKey, "");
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

    function _pay(bytes32 id, address to, uint128 amt) internal returns (uint8 st, TwinSealVault.Reason r) {
        vm.prank(agent);
        return vault.agentPay(id, to, amt, keccak256("req"));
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
        (uint8 st, TwinSealVault.Reason r) = _pay(id, attacker, 0.5e6);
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
        bytes32 d = vault.withdrawDigest(owner, owner, 5e6, wn);
        bytes memory wrongKeySig = pq.fakeSign(otherPqKey, d);
        bytes memory goodSig = pq.fakeSign(pqKey, d);
        // stolen wallet without the post-quantum key
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        vault.withdraw(owner, 5e6, wrongKeySig);
        // the owner's post-quantum signature, sent from another wallet
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NoPqKey.selector);
        vault.withdraw(attacker, 5e6, goodSig);
        vm.prank(owner);
        vault.withdraw(owner, 5e6, goodSig);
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
}

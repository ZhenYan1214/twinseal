// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TwinSealVault, IMLDSA65Verifier} from "../src/TwinSealVault.sol";
import {Sentinel} from "../src/Sentinel.sol";
import {MockPQVerifier} from "../src/mocks/MockPQVerifier.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice A verifier that reverts instead of returning, to reach the `catch` in `_pqValid`.
contract RevertingPQVerifier is IMLDSA65Verifier {
    function verify(bytes calldata, bytes32, bytes calldata) external pure returns (bytes4) {
        revert("broken verifier");
    }
}

/// @notice The branches the other suites leave out (guards on unknown ids and zero addresses, the read-only
///         previews, a verifier that reverts) and exact-boundary checks that kill the mutants of
///         tools/mutation-test.mjs. Same helpers and fixtures as TwinSealVault.t.sol.
contract CoverageTest is Test {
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

    function setUp() public {
        (owner, ownerKey) = makeAddrAndKey("owner");
        token = new MockUSD8();
        pq = new MockPQVerifier();
        vault = new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(pq)));
        token.mint(owner, 100e6);
        vm.startPrank(owner);
        token.approve(address(vault), type(uint256).max);
        _registerKey(pqKey);
        vault.deposit(owner, 20e6);
        vm.stopPrank();
        vm.warp(1_800_000_000);
    }

    // ---------------------------------------------------------------- helpers

    function _registerKey(bytes memory key) internal {
        (, uint64 nonce,,,) = vault.account(owner);
        bytes32 d = vault.setPqKeyDigest(owner, keccak256(key), nonce);
        vault.setPqKey(key, pq.fakeSign(key, d), "");
    }

    function _payees() internal view returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = shopA < shopB ? (shopA, shopB) : (shopB, shopA);
    }

    /// Listed payees: 2.00 per payment, 5.00 a day, 10.00 in total, the owner approves above 1.00.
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

    function _submit(TwinSealVault.Mandate memory m, address[] memory payees) internal returns (bytes32) {
        bytes32 d = vault.mandateDigest(m);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKey, d);
        return vault.createMandate(m, payees, abi.encodePacked(r, s, v), pq.fakeSign(pqKey, d));
    }

    function _create() internal returns (bytes32) {
        return _submit(_mandate(), _payees());
    }

    uint256 refCounter;

    function _pay(bytes32 id, address to, uint128 amt) internal returns (uint8 st, TwinSealVault.Reason r) {
        vm.prank(agent);
        return vault.agentPay(id, to, amt, keccak256(abi.encode("cov", ++refCounter)));
    }

    function _reason(TwinSealVault.Reason got, TwinSealVault.Reason want) internal pure {
        assertEq(uint8(got), uint8(want));
    }

    // ---------------------------------------------------------------- guards on unknown ids and zero addresses

    function test_constructor_rejectsZeroAddresses() public {
        vm.expectRevert(TwinSealVault.ZeroAddress.selector);
        new TwinSealVault(IERC20(address(0)), IMLDSA65Verifier(address(pq)));
        vm.expectRevert(TwinSealVault.ZeroAddress.selector);
        new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(0)));
    }

    function test_unknownMandate_reverts() public {
        bytes32 nope = keccak256("no such mandate");
        vm.prank(agent);
        vm.expectRevert(TwinSealVault.UnknownMandate.selector);
        vault.agentPay(nope, shopA, 1e6, bytes32(0));
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.UnknownMandate.selector);
        vault.revoke(nope);
        vm.expectRevert(TwinSealVault.UnknownMandate.selector);
        vault.preview(nope, shopA, 1e6);
        vm.expectRevert(TwinSealVault.UnknownMandate.selector);
        vault.previewRef(nope, shopA, 1e6, bytes32(0));
        vm.expectRevert(TwinSealVault.UnknownMandate.selector);
        vault.check(nope, shopA, 1e6, bytes32(0));
    }

    function test_zeroAddress_depositAndWithdraw() public {
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.ZeroAddress.selector);
        vault.deposit(address(0), 1e6);

        (,, uint64 wn,,) = vault.account(owner);
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = pq.fakeSign(pqKey, vault.withdrawDigest(owner, address(0), 1e6, wn, dl));
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.ZeroAddress.selector);
        vault.withdraw(address(0), 1e6, dl, sig);
    }

    function test_create_needsARegisteredPqKey() public {
        (address noKey, uint256 noKeyPk) = makeAddrAndKey("no-pq-key");
        TwinSealVault.Mandate memory m = _mandate();
        m.owner = noKey;
        m.nonce = 0;
        bytes32 d = vault.mandateDigest(m);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(noKeyPk, d);
        bytes memory pqSig = pq.fakeSign(pqKey, d); // computed first: expectRevert applies to the next call
        address[] memory payees = _payees();
        vm.expectRevert(TwinSealVault.NoPqKey.selector);
        vault.createMandate(m, payees, abi.encodePacked(r, s, v), pqSig);
    }

    function test_expire_onlyWaitingRequests() public {
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.expire(42);
        bytes32 id = _create();
        _pay(id, shopA, 1.5e6); // request 1, held
        vm.prank(owner);
        vault.reject(1);
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.expire(1);
    }

    function test_rejectAndFlag_needsAWaitingRequestAndTheOwner() public {
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.rejectAndFlag(7);

        TwinSealVault.Mandate memory m = _mandate();
        m.openCap = 50_000;
        m.openDailyCap = 200_000;
        m.openTrust = 1;
        bytes32 id = _submit(m, _payees());
        _pay(id, attacker, 10_000); // request 1: unlisted and unvouched, held
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NotOwner.selector);
        vault.rejectAndFlag(1);
        assertEq(vault.sentinel().record(attacker).flags, 0);
    }

    // ---------------------------------------------------------------- a broken verifier fails closed

    function test_pqVerifierThatReverts_countsAsABadSignature() public {
        RevertingPQVerifier bad = new RevertingPQVerifier();
        TwinSealVault v2 = new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(bad)));
        bytes32 d = v2.setPqKeyDigest(owner, keccak256(pqKey), 0);
        bytes memory sig = pq.fakeSign(pqKey, d); // a well-formed 3309-byte signature, so verify() is reached
        vm.prank(owner);
        vm.expectRevert(TwinSealVault.BadPqSignature.selector);
        v2.setPqKey(pqKey, sig, "");
    }

    // ---------------------------------------------------------------- read-only previews agree with agentPay

    function test_previews_matchAgentPay() public {
        bytes32 id = _create();
        _reason(vault.preview(id, shopA, 0.5e6), TwinSealVault.Reason.None);
        _reason(vault.preview(id, attacker, 0.5e6), TwinSealVault.Reason.PayeeNotAllowed);
        _reason(vault.preview(id, shopA, 3e6), TwinSealVault.Reason.OverPerPaymentCap);

        bytes32 ref = keccak256("invoice-1");
        _reason(vault.previewRef(id, shopA, 0.5e6, ref), TwinSealVault.Reason.None);
        vm.prank(agent);
        vault.agentPay(id, shopA, 0.5e6, ref);
        _reason(vault.previewRef(id, shopA, 0.5e6, ref), TwinSealVault.Reason.DuplicateRef);
        _reason(vault.preview(id, shopA, 0.5e6), TwinSealVault.Reason.None); // preview leaves the ref out
    }

    function test_check_reportsAFullQueueAsTooManyHeld() public {
        bytes32 id = _create();
        (uint8 outcome, TwinSealVault.Reason r) = vault.check(id, shopA, 1.5e6, bytes32(0));
        assertEq(outcome, 1);
        for (uint256 i = 0; i < vault.MAX_HELD(); i++) {
            _pay(id, shopA, 1.5e6);
        }
        (outcome, r) = vault.check(id, shopA, 1.5e6, bytes32(0));
        assertEq(outcome, 2);
        _reason(r, TwinSealVault.Reason.TooManyHeld);
        (uint8 st, TwinSealVault.Reason r2) = _pay(id, shopA, 1.5e6);
        assertEq(st, 2);
        _reason(r2, TwinSealVault.Reason.TooManyHeld);
        // a payment that needs no approval is unaffected by the queue
        (outcome,) = vault.check(id, shopA, 0.5e6, bytes32(0));
        assertEq(outcome, 0);
    }

    // ---------------------------------------------------------------- caps are inclusive (exactly at a cap is paid)

    function test_perPaymentCap_isInclusive() public {
        TwinSealVault.Mandate memory m = _mandate();
        m.approvalThreshold = type(uint128).max; // nothing waits, so the cap is the only rule in play
        bytes32 id = _submit(m, _payees());
        (uint8 st,) = _pay(id, shopA, 2e6);
        assertEq(st, 0);
        (uint8 st2, TwinSealVault.Reason r) = _pay(id, shopA, 2e6 + 1);
        assertEq(st2, 2);
        _reason(r, TwinSealVault.Reason.OverPerPaymentCap);
    }

    function test_dailyCap_isInclusive() public {
        bytes32 id = _create();
        _pay(id, shopA, 1e6);
        _pay(id, shopA, 1e6);
        _pay(id, shopA, 1e6);
        _pay(id, shopA, 1e6);
        (uint8 st,) = _pay(id, shopA, 1e6); // 5.00 of 5.00
        assertEq(st, 0);
        (uint8 st2, TwinSealVault.Reason r) = _pay(id, shopA, 1);
        assertEq(st2, 2);
        _reason(r, TwinSealVault.Reason.OverDailyCap);
    }

    function test_totalCap_isInclusive() public {
        TwinSealVault.Mandate memory m = _mandate();
        m.dailyCap = 100e6;
        m.totalCap = 3e6;
        bytes32 id = _submit(m, _payees());
        _pay(id, shopA, 1e6);
        _pay(id, shopA, 1e6);
        (uint8 st,) = _pay(id, shopA, 1e6); // 3.00 of 3.00
        assertEq(st, 0);
        (uint8 st2, TwinSealVault.Reason r) = _pay(id, shopA, 1);
        assertEq(st2, 2);
        _reason(r, TwinSealVault.Reason.OverTotalCap);
    }

    function test_dailyWindow_isAUtcDay_notAnHour() public {
        bytes32 id = _create();
        vm.warp((block.timestamp / 1 days) * 1 days + 1 hours); // 01:00 UTC
        for (uint256 i = 0; i < 5; i++) {
            _pay(id, shopA, 1e6);
        }
        vm.warp(block.timestamp + 2 hours); // 03:00, same day
        (uint8 st, TwinSealVault.Reason r) = _pay(id, shopA, 1e6);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.OverDailyCap);
        vm.warp((block.timestamp / 1 days + 1) * 1 days); // 00:00 the next day
        (st,) = _pay(id, shopA, 1e6);
        assertEq(st, 0);
    }

    // ---------------------------------------------------------------- Sentinel status: a tie is Flagged

    function test_sentinel_status_tieBetweenFlagsAndVouchesIsFlagged() public {
        Sentinel st = new Sentinel(); // this test contract is its vault, so it may write
        address payee = makeAddr("payee");
        address o1 = makeAddr("o1");
        address o2 = makeAddr("o2");
        address o3 = makeAddr("o3");
        assertEq(uint8(st.status(payee)), uint8(Sentinel.Status.Unknown));
        st.vouch(payee, o1);
        assertEq(uint8(st.status(payee)), uint8(Sentinel.Status.Trusted));
        st.flag(payee, o2); // 1 vouch, 1 flag: a tie
        assertEq(uint8(st.status(payee)), uint8(Sentinel.Status.Flagged));
        st.vouch(payee, o3); // 2 vouches, 1 flag
        assertEq(uint8(st.status(payee)), uint8(Sentinel.Status.Disputed));
        st.flag(payee, o3); // o3 changes its mind: 1 vouch, 2 flags
        (uint32 vouches, uint32 flags) = st.counts(payee);
        assertEq(vouches, 1);
        assertEq(flags, 2);
        assertEq(uint8(st.status(payee)), uint8(Sentinel.Status.Flagged));
    }
}

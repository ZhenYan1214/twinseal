// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TwinSealVault, IMLDSA65Verifier} from "../src/TwinSealVault.sol";
import {Sentinel} from "../src/Sentinel.sol";
import {MockPQVerifier} from "../src/mocks/MockPQVerifier.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Open spending and the Sentinel: three owners (Alice, Bob, Carol), each with an agent.
///         What one owner decides about a payee changes what the other owners' agents may do.
contract OpenSpendingTest is Test {
    MockUSD8 token;
    MockPQVerifier pq;
    TwinSealVault vault;
    Sentinel sentinel;

    string[3] names = ["alice", "bob", "carol"];
    address[3] owners;
    uint256[3] keys;
    address[3] agents;
    bytes[3] pqKeys;

    uint256 constant ALICE = 0;
    uint256 constant BOB = 1;
    uint256 constant CAROL = 2;

    address shop = address(0xA11); // on Alice's and Carol's lists
    address cafe = address(0xB22); // on Carol's list only
    address newShop = makeAddr("newShop"); // on nobody's list
    address attacker = makeAddr("attacker");

    uint256 refCounter;

    function setUp() public {
        token = new MockUSD8();
        pq = new MockPQVerifier();
        vault = new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(pq)));
        sentinel = vault.sentinel();
        for (uint256 i = 0; i < 3; i++) {
            (owners[i], keys[i]) = makeAddrAndKey(names[i]);
            agents[i] = makeAddr(string.concat(names[i], "-agent"));
            pqKeys[i] = abi.encodePacked("pq-", names[i]);
            token.mint(owners[i], 100e6);
            vm.startPrank(owners[i]);
            token.approve(address(vault), type(uint256).max);
            (, uint64 nonce,,,) = vault.account(owners[i]);
            bytes32 d = vault.setPqKeyDigest(owners[i], keccak256(pqKeys[i]), nonce);
            vault.setPqKey(pqKeys[i], pq.fakeSign(pqKeys[i], d), "");
            vault.deposit(owners[i], 20e6);
            vm.stopPrank();
        }
        vm.warp(1_800_000_000);
    }

    // ---------------------------------------------------------------- helpers

    function _list(address a) internal pure returns (address[] memory p) {
        p = new address[](1);
        p[0] = a;
    }

    function _list(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = a < b ? (a, b) : (b, a);
    }

    function _none() internal pure returns (address[] memory p) {
        p = new address[](0);
    }

    /// A mandate that also allows open spending: 0.05 per payment and 0.20 a day to unlisted payees, once
    /// `trust` owners vouch for them. Listed payees: 2.00 per payment, 5.00 a day, the owner approves above 1.00.
    function _open(uint256 o, address[] memory payees, uint32 trust) internal view returns (TwinSealVault.Mandate memory m) {
        (, uint64 nonce,,,) = vault.account(owners[o]);
        m = TwinSealVault.Mandate({
            owner: owners[o],
            agent: agents[o],
            payeesHash: keccak256(abi.encodePacked(payees)),
            perPaymentCap: 2e6,
            dailyCap: 5e6,
            totalCap: 10e6,
            approvalThreshold: 1e6,
            openCap: 50_000,
            openDailyCap: 200_000,
            openTrust: trust,
            validUntil: uint64(block.timestamp + 7 days),
            nonce: nonce
        });
    }

    function _strict(uint256 o, address[] memory payees) internal view returns (TwinSealVault.Mandate memory m) {
        m = _open(o, payees, 0);
        m.openCap = 0;
        m.openDailyCap = 0;
    }

    function _submit(uint256 o, TwinSealVault.Mandate memory m, address[] memory payees) internal returns (bytes32) {
        bytes32 d = vault.mandateDigest(m);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[o], d);
        return vault.createMandate(m, payees, abi.encodePacked(r, s, v), pq.fakeSign(pqKeys[o], d));
    }

    function _pay(uint256 o, bytes32 id, address to, uint128 amt) internal returns (uint8 st, TwinSealVault.Reason r) {
        vm.prank(agents[o]);
        return vault.agentPay(id, to, amt, keccak256(abi.encode("req", ++refCounter)));
    }

    function _reason(TwinSealVault.Reason got, TwinSealVault.Reason want) internal pure {
        assertEq(uint8(got), uint8(want));
    }

    // ---------------------------------------------------------------- lists vouch

    function test_listingAPayee_vouchesForIt() public {
        _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        assertEq(sentinel.record(shop).vouches, 1);
        // a second mandate of the same owner counts once
        _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        assertEq(sentinel.record(shop).vouches, 1);
        _submit(CAROL, _strict(CAROL, _list(shop, cafe)), _list(shop, cafe));
        assertEq(sentinel.record(shop).vouches, 2);
        assertEq(sentinel.record(cafe).vouches, 1);
        assertEq(uint8(sentinel.status(shop)), uint8(Sentinel.Status.Trusted));
        assertEq(sentinel.count(), 2);
    }

    // ---------------------------------------------------------------- strict mandates are unchanged

    function test_strictMandate_refusesUnlisted_andRecordsTheAttempt() public {
        bytes32 id = _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        (uint8 st, TwinSealVault.Reason r) = _pay(ALICE, id, attacker, 10_000);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.PayeeNotAllowed);
        assertEq(token.balanceOf(attacker), 0);
        Sentinel.Record memory rec = sentinel.record(attacker);
        assertEq(rec.attempts, 1);
        assertEq(rec.vouches + rec.flags, 0);
        // the same owner's agent trying again counts once
        _pay(ALICE, id, attacker, 10_000);
        assertEq(sentinel.record(attacker).attempts, 1);
        // an attempt is not a flag: the payee is still unknown, not flagged
        assertEq(uint8(sentinel.status(attacker)), uint8(Sentinel.Status.Unknown));
    }

    // ---------------------------------------------------------------- open spending

    function test_open_trustedPayee_isPaidWithoutAsking() public {
        // Alice and Carol list the shop. Bob never did, and his list is empty.
        _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        _submit(CAROL, _strict(CAROL, _list(shop)), _list(shop));
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());

        (uint8 st,) = _pay(BOB, bob, shop, 50_000);
        assertEq(st, 0);
        assertEq(token.balanceOf(shop), 50_000);
        assertEq(vault.mandate(bob).spentOpenToday, 50_000);
        // a payment that nobody had to approve is not a vouch
        assertEq(sentinel.record(shop).vouches, 2);
    }

    function test_open_tooFewVouches_waitsForTheOwner() public {
        _submit(CAROL, _strict(CAROL, _list(cafe)), _list(cafe)); // one vouch
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());

        (uint8 st,) = _pay(BOB, bob, cafe, 50_000);
        assertEq(st, 1);
        assertEq(token.balanceOf(cafe), 0);
        (uint8 outcome,) = vault.check(bob, cafe, 50_000, bytes32(0));
        assertEq(outcome, 1);

        // Bob approves: paid, and Bob now vouches too
        vm.prank(owners[BOB]);
        vault.approve(1);
        assertEq(token.balanceOf(cafe), 50_000);
        assertEq(sentinel.record(cafe).vouches, 2);
        // so the next payment needs no approval
        (st,) = _pay(BOB, bob, cafe, 50_000);
        assertEq(st, 0);
    }

    function test_open_brandNewAddress_isNeverPaidUnasked() public {
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 1), _none());
        (uint8 st,) = _pay(BOB, bob, newShop, 1);
        assertEq(st, 1); // even one unit, even with the lowest trust setting
        assertEq(token.balanceOf(newShop), 0);
    }

    function test_open_capsApplyToUnlistedPayees() public {
        _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 1), _none());

        (uint8 st, TwinSealVault.Reason r) = _pay(BOB, bob, shop, 50_001);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.OverOpenCap);

        for (uint256 i = 0; i < 4; i++) {
            (st,) = _pay(BOB, bob, shop, 50_000);
            assertEq(st, 0);
        }
        (st, r) = _pay(BOB, bob, shop, 50_000);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.OverOpenDailyCap);
        assertEq(token.balanceOf(shop), 200_000);

        // the next day the open budget is back
        vm.warp(block.timestamp + 1 days);
        (st,) = _pay(BOB, bob, shop, 50_000);
        assertEq(st, 0);
    }

    function test_open_listedPayeesKeepTheirOwnCaps() public {
        // Bob lists the shop himself: the open caps don't apply to it, and its payments don't use the open budget
        bytes32 bob = _submit(BOB, _open(BOB, _list(shop), 2), _list(shop));
        (uint8 st,) = _pay(BOB, bob, shop, 900_000);
        assertEq(st, 0);
        assertEq(vault.mandate(bob).spentOpenToday, 0);
    }

    // ---------------------------------------------------------------- one owner's decision reaches the others

    function test_flag_byOneOwner_stopsEveryOtherAgent() public {
        bytes32 alice = _submit(ALICE, _open(ALICE, _list(shop), 2), _list(shop));
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());

        // Alice's agent is tricked: a new address, so the vault asks Alice
        (uint8 st,) = _pay(ALICE, alice, attacker, 50_000);
        assertEq(st, 1);
        // Alice says no and flags it
        vm.prank(owners[ALICE]);
        vault.rejectAndFlag(1);
        assertEq(vault.pending(1).status, 3);
        assertEq(uint8(sentinel.status(attacker)), uint8(Sentinel.Status.Flagged));

        // the same trick on Bob's agent: refused at once, Bob is never asked
        TwinSealVault.Reason r;
        (st, r) = _pay(BOB, bob, attacker, 50_000);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.FlaggedPayee);
        assertEq(vault.mandate(bob).held, 0);
        assertEq(token.balanceOf(attacker), 0);
        assertEq(sentinel.record(attacker).attempts, 1);
        (uint8 outcome, TwinSealVault.Reason why) = vault.check(bob, attacker, 50_000, bytes32(0));
        assertEq(outcome, 2);
        _reason(why, TwinSealVault.Reason.FlaggedPayee);
    }

    function test_flag_freshAddressGetsNothing_soRotatingAddressesDoesNotHelp() public {
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 1), _none());
        for (uint160 i = 1; i <= 5; i++) {
            address fresh = address(0xF00000 + i);
            (uint8 st,) = _pay(BOB, bob, fresh, 10_000);
            assertEq(st, 1);
            assertEq(token.balanceOf(fresh), 0);
        }
    }

    function test_approve_doesNotOverrideAFlag() public {
        bytes32 alice = _submit(ALICE, _open(ALICE, _none(), 2), _none());
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());
        _pay(ALICE, alice, attacker, 50_000); // request 1
        _pay(BOB, bob, attacker, 50_000); // request 2
        vm.prank(owners[ALICE]);
        vault.rejectAndFlag(1);

        // Bob approves his request anyway: the payee was flagged in the meantime, so nothing moves
        vm.prank(owners[BOB]);
        vault.approve(2);
        assertEq(vault.pending(2).status, 4);
        assertEq(token.balanceOf(attacker), 0);
        assertEq(sentinel.record(attacker).vouches, 0);
    }

    function test_list_alwaysWins_overAFlag() public {
        bytes32 alice = _submit(ALICE, _open(ALICE, _none(), 2), _none());
        _pay(ALICE, alice, cafe, 50_000);
        vm.prank(owners[ALICE]);
        vault.rejectAndFlag(1);
        assertEq(uint8(sentinel.status(cafe)), uint8(Sentinel.Status.Flagged));

        // Carol puts the cafe on her own list with both keys: her agent pays it, whatever others think
        bytes32 carol = _submit(CAROL, _strict(CAROL, _list(cafe)), _list(cafe));
        (uint8 st,) = _pay(CAROL, carol, cafe, 500_000);
        assertEq(st, 0);
    }

    function test_disputedPayee_isRefused_vouchesCantOutvoteAFlag() public {
        // two owners list the shop, then one other owner flags it
        _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        _submit(CAROL, _strict(CAROL, _list(shop)), _list(shop));
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 1), _none());
        (uint8 st,) = _pay(BOB, bob, shop, 10_000);
        assertEq(st, 0); // trusted so far

        // Bob flags it from a second mandate that asks him until three owners vouch
        TwinSealVault.Mandate memory m = _open(BOB, _none(), 3);
        bytes32 bob2 = _submit(BOB, m, _none());
        (st,) = _pay(BOB, bob2, shop, 10_000);
        assertEq(st, 1);
        vm.prank(owners[BOB]);
        vault.rejectAndFlag(1);
        assertEq(uint8(sentinel.status(shop)), uint8(Sentinel.Status.Disputed));

        // one flag against two vouches: refused for every agent that relies on others' vouches
        TwinSealVault.Reason r;
        (st, r) = _pay(BOB, bob, shop, 10_000);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.FlaggedPayee);
        // the owners who listed it themselves still decide for their own agents
        bytes32 carol = _submit(CAROL, _strict(CAROL, _list(shop)), _list(shop));
        (st,) = _pay(CAROL, carol, shop, 10_000);
        assertEq(st, 0);
    }

    // ---------------------------------------------------------------- flag after paying

    function test_tricked_approved_thenReported_protectsEveryone() public {
        bytes32 alice = _submit(ALICE, _open(ALICE, _none(), 2), _none());
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());

        // Alice's agent is tricked, and so is Alice: she approves, the attacker is paid, Alice now vouches
        (uint8 st,) = _pay(ALICE, alice, attacker, 50_000);
        assertEq(st, 1);
        vm.prank(owners[ALICE]);
        vault.approve(1);
        assertEq(token.balanceOf(attacker), 50_000);
        assertEq(sentinel.record(attacker).vouches, 1);
        assertTrue(vault.hasPaid(owners[ALICE], attacker));

        // she finds out and reports it: her vouch becomes a flag
        vm.prank(owners[ALICE]);
        vault.flagPayee(attacker);
        Sentinel.Record memory rec = sentinel.record(attacker);
        assertEq(rec.vouches, 0);
        assertEq(rec.flags, 1);

        // the same trick on Bob's agent: refused at once, nothing more leaves any vault
        TwinSealVault.Reason r;
        (st, r) = _pay(BOB, bob, attacker, 50_000);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.FlaggedPayee);
        assertEq(token.balanceOf(attacker), 50_000);
    }

    function test_flagPayee_aTrustedShopTakenOver_stopsOtherAgents() public {
        _submit(ALICE, _strict(ALICE, _list(shop)), _list(shop));
        _submit(CAROL, _strict(CAROL, _list(shop)), _list(shop));
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());
        (uint8 st,) = _pay(BOB, bob, shop, 10_000);
        assertEq(st, 0); // two owners vouch: paid unasked

        // the shop is taken over; Bob, who paid it, reports it
        vm.prank(owners[BOB]);
        vault.flagPayee(shop);

        // no agent pays it on the strength of other owners' vouches any more
        TwinSealVault.Reason r;
        (st, r) = _pay(BOB, bob, shop, 10_000);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.FlaggedPayee);
    }

    function test_flagPayee_onlyAfterAPayment() public {
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 2), _none());
        // never paid: a stranger, an owner with no history, an owner whose request is only held
        vm.prank(attacker);
        vm.expectRevert(TwinSealVault.NeverPaid.selector);
        vault.flagPayee(shop);
        vm.prank(owners[ALICE]);
        vm.expectRevert(TwinSealVault.NeverPaid.selector);
        vault.flagPayee(shop);
        (uint8 st,) = _pay(BOB, bob, newShop, 10_000);
        assertEq(st, 1);
        vm.prank(owners[BOB]);
        vm.expectRevert(TwinSealVault.NeverPaid.selector);
        vault.flagPayee(newShop);
        assertEq(sentinel.record(shop).flags, 0);
        assertEq(sentinel.record(newShop).flags, 0);
    }

    function test_latestDecisionCounts_perOwner() public {
        bytes32 alice = _submit(ALICE, _open(ALICE, _none(), 5), _none());
        _pay(ALICE, alice, newShop, 10_000); // 1
        vm.prank(owners[ALICE]);
        vault.rejectAndFlag(1);
        Sentinel.Record memory r = sentinel.record(newShop);
        assertEq(r.flags, 1);
        assertEq(r.vouches, 0);

        // Alice changes her mind and lists it: her flag becomes a vouch
        _submit(ALICE, _strict(ALICE, _list(newShop)), _list(newShop));
        r = sentinel.record(newShop);
        assertEq(r.flags, 0);
        assertEq(r.vouches, 1);
        assertEq(uint8(sentinel.status(newShop)), uint8(Sentinel.Status.Trusted));
    }

    // ---------------------------------------------------------------- who may flag, and what

    function test_rejectAndFlag_onlyTheOwner_onlyUnlistedPayees() public {
        bytes32 alice = _submit(ALICE, _open(ALICE, _list(shop), 2), _list(shop));
        _pay(ALICE, alice, shop, 1_500_000); // 1: listed, above the approval threshold
        _pay(ALICE, alice, attacker, 10_000); // 2: unlisted

        vm.prank(owners[ALICE]);
        vm.expectRevert(TwinSealVault.PayeeListed.selector);
        vault.rejectAndFlag(1);

        vm.prank(owners[BOB]);
        vm.expectRevert(TwinSealVault.NotOwner.selector);
        vault.rejectAndFlag(2);
        vm.prank(agents[ALICE]);
        vm.expectRevert(TwinSealVault.NotOwner.selector);
        vault.rejectAndFlag(2);

        // a plain reject says nothing about the payee
        vm.prank(owners[ALICE]);
        vault.reject(2);
        assertEq(sentinel.record(attacker).flags, 0);
        vm.prank(owners[ALICE]);
        vm.expectRevert(TwinSealVault.NotWaiting.selector);
        vault.rejectAndFlag(2);
    }

    function test_sentinel_onlyTheVaultWrites() public {
        vm.expectRevert(Sentinel.NotVault.selector);
        sentinel.vouch(attacker, owners[ALICE]);
        vm.expectRevert(Sentinel.NotVault.selector);
        sentinel.flag(shop, owners[ALICE]);
        vm.expectRevert(Sentinel.NotVault.selector);
        sentinel.attempt(shop, owners[ALICE]);
        assertEq(sentinel.vault(), address(vault));
    }

    function test_sentinel_list() public {
        _submit(ALICE, _strict(ALICE, _list(shop, cafe)), _list(shop, cafe));
        bytes32 id = _submit(BOB, _strict(BOB, _list(shop)), _list(shop));
        _pay(BOB, id, attacker, 1);
        (address[] memory payees, Sentinel.Record[] memory recs, Sentinel.Status[] memory sts) = sentinel.list(0, 10);
        assertEq(payees.length, 3);
        assertEq(payees[2], attacker);
        assertEq(recs[2].attempts, 1);
        assertEq(uint8(sts[2]), uint8(Sentinel.Status.Unknown));
        (payees,,) = sentinel.list(2, 10);
        assertEq(payees.length, 1);
        (payees,,) = sentinel.list(9, 10);
        assertEq(payees.length, 0);
    }

    // ---------------------------------------------------------------- mandate shape

    function test_create_openSpendingNeedsTrustAndADailyBudget() public {
        TwinSealVault.Mandate memory m = _open(BOB, _none(), 0); // would pay a brand-new address unasked
        vm.expectRevert(TwinSealVault.BadMandate.selector);
        vault.createMandate(m, _none(), "", "");

        m = _open(BOB, _none(), 1);
        m.openDailyCap = m.openCap - 1;
        vm.expectRevert(TwinSealVault.BadMandate.selector);
        vault.createMandate(m, _none(), "", "");

        // open fields without open spending are a mistake, not a silent no-op
        m = _strict(BOB, _list(shop));
        m.openTrust = 2;
        vm.expectRevert(TwinSealVault.BadMandate.selector);
        vault.createMandate(m, _list(shop), "", "");

        // an empty list is fine only with open spending
        m = _strict(BOB, _none());
        vm.expectRevert(TwinSealVault.BadPayees.selector);
        vault.createMandate(m, _none(), "", "");
    }

    function test_open_neverPaysTheVaultOrZero() public {
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 1), _none());
        (uint8 st, TwinSealVault.Reason r) = _pay(BOB, bob, address(vault), 1);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.PayeeNotAllowed);
        (st, r) = _pay(BOB, bob, address(0), 1);
        assertEq(st, 2);
        _reason(r, TwinSealVault.Reason.PayeeNotAllowed);
        assertEq(sentinel.count(), 0);
    }

    function test_open_heldRequestStillObeysCapsAtApproval() public {
        bytes32 bob = _submit(BOB, _open(BOB, _none(), 1), _none());
        for (uint256 i = 0; i < 5; i++) _pay(BOB, bob, newShop, 50_000); // five requests, 0.25 in all
        vm.startPrank(owners[BOB]);
        for (uint256 id = 1; id <= 4; id++) vault.approve(id);
        vault.approve(5); // would pass the 0.20 open daily cap
        vm.stopPrank();
        assertEq(vault.pending(5).status, 4);
        assertEq(token.balanceOf(newShop), 200_000);
    }
}

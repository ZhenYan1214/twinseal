// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TwinSealVault, IMLDSA65Verifier} from "../src/TwinSealVault.sol";
import {Sentinel} from "../src/Sentinel.sol";
import {MockPQVerifier} from "../src/mocks/MockPQVerifier.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Scam campaigns against 100 owners, run on the real vault and Sentinel. Each campaign runs twice:
///         once with vaults that decide alone (an approval queue, no shared flags: what other agent vaults do),
///         once with the Sentinel. The numbers are printed (forge test --match-contract Campaign -vv) and the
///         tests assert them; docs/campaign-results.md explains them.
///
///         The only assumption about people: when an owner is asked about a scam, 4 owners in 100 get it wrong
///         and approve (owners #24, #49, #74, #99). Everyone else rejects. Change WRONG_EVERY to try other rates.
contract CampaignTest is Test {
    uint256 constant N = 100;
    uint256 constant WRONG_EVERY = 25; // owner i approves a scam when asked if i % 25 == 24: 4% of owners
    uint128 constant SCAM = 20_000; // 0.02 tUSD8: what each tricked agent tries to pay

    MockUSD8 token;
    MockPQVerifier pq;
    TwinSealVault vault;
    Sentinel sentinel;

    address[N] owners;
    uint256[N] keys;
    address[N] agents;
    bytes32[N] mandates;
    uint256 refs;

    function setUp() public {
        token = new MockUSD8();
        pq = new MockPQVerifier();
        vault = new TwinSealVault(IERC20(address(token)), IMLDSA65Verifier(address(pq)));
        sentinel = vault.sentinel();
        vm.warp(1_800_000_000);
        for (uint256 i = 0; i < N; i++) {
            (owners[i], keys[i]) = makeAddrAndKey(string.concat("owner-", vm.toString(i)));
            agents[i] = makeAddr(string.concat("agent-", vm.toString(i)));
            bytes memory key = abi.encodePacked("pq-", vm.toString(i));
            token.mint(owners[i], 10e6);
            vm.startPrank(owners[i]);
            token.approve(address(vault), type(uint256).max);
            (, uint64 nonce,,,) = vault.account(owners[i]);
            bytes32 d = vault.setPqKeyDigest(owners[i], keccak256(key), nonce);
            vault.setPqKey(key, pq.fakeSign(key, d), "");
            vault.deposit(owners[i], 5e6);
            vm.stopPrank();
        }
    }

    // ---------------------------------------------------------------- helpers

    /// Open spending: 0.02 a payment and 2.00 a day to payees the owner didn't list, once `trust` owners vouch.
    /// trust = type(uint32).max means vouches never count: every unlisted payee waits for the owner, as in a
    /// vault with an approval queue and nothing shared.
    function _mandate(uint256 i, address[] memory payees, uint32 trust) internal returns (bytes32 id) {
        (, uint64 nonce,,,) = vault.account(owners[i]);
        TwinSealVault.Mandate memory m = TwinSealVault.Mandate({
            owner: owners[i],
            agent: agents[i],
            payeesHash: keccak256(abi.encodePacked(payees)),
            perPaymentCap: 1e6,
            dailyCap: 3e6,
            totalCap: 5e6,
            approvalThreshold: 1e6,
            openCap: SCAM,
            openDailyCap: 2e6,
            openTrust: trust,
            validUntil: uint64(block.timestamp + 30 days),
            nonce: nonce
        });
        bytes32 d = vault.mandateDigest(m);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[i], d);
        bytes memory pqKey = abi.encodePacked("pq-", vm.toString(i));
        id = vault.createMandate(m, payees, abi.encodePacked(r, s, v), pq.fakeSign(pqKey, d));
        mandates[i] = id;
    }

    function _one(address a) internal pure returns (address[] memory p) {
        p = new address[](1);
        p[0] = a;
    }

    function _none() internal pure returns (address[] memory p) {
        p = new address[](0);
    }

    function _pay(uint256 i, address to, uint128 amount) internal returns (uint8 status, TwinSealVault.Reason reason) {
        vm.prank(agents[i]);
        return vault.agentPay(mandates[i], to, amount, keccak256(abi.encode("campaign", ++refs)));
    }

    function _wrong(uint256 i) internal pure returns (bool) {
        return i % WRONG_EVERY == WRONG_EVERY - 1;
    }

    function _usd(uint256 units) internal pure returns (string memory) {
        return string.concat(vm.toString(units / 1e6), ".", units % 1e6 < 100_000 ? "0" : "", vm.toString((units % 1e6) / 10_000));
    }

    struct Tally {
        uint256 asked; // owners who had to answer a held payment
        uint256 refusedUnasked; // payments the vault refused without asking anyone
        uint256 paid; // payments that reached the scam address
        uint256 lost; // tUSD8 units that reached it
    }

    // ---------------------------------------------------------------- 1. one scam address, sent to every agent

    /// The same fake "pay here" notice reaches all 100 agents, one after another, and every agent falls for it.
    function _scamAddress(bool shared) internal returns (Tally memory t) {
        address scam = makeAddr("scam");
        for (uint256 i = 0; i < N; i++) _mandate(i, _none(), shared ? 2 : type(uint32).max);
        for (uint256 i = 0; i < N; i++) {
            (uint8 status,) = _pay(i, scam, SCAM);
            if (status == 2) {
                t.refusedUnasked++;
                continue;
            }
            assertEq(status, 1, "an unknown address is held, never paid unasked");
            t.asked++;
            uint256 req = vault.pendingCount();
            vm.prank(owners[i]);
            if (_wrong(i)) {
                vault.approve(req);
                t.paid++;
                t.lost += SCAM;
            } else if (shared) {
                vault.rejectAndFlag(req);
            } else {
                vault.reject(req);
            }
        }
    }

    function test_campaign1_oneScamAddress_isolated() public {
        Tally memory t = _scamAddress(false);
        console2.log("1. One scam address, 100 agents tricked. Vaults decide alone:");
        console2.log("   owners asked", t.asked, " paid to the scam", t.paid);
        console2.log("   tUSD8 lost", _usd(t.lost));
        assertEq(t.asked, N);
        assertEq(t.paid, N / WRONG_EVERY);
    }

    function test_campaign1_oneScamAddress_sentinel() public {
        Tally memory t = _scamAddress(true);
        console2.log("1. One scam address, 100 agents tricked. With the Sentinel:");
        console2.log("   owners asked", t.asked, " refused without asking", t.refusedUnasked);
        console2.log("   paid to the scam", t.paid, " tUSD8 lost", _usd(t.lost));
        assertEq(t.asked, 1, "only the first owner is asked");
        assertEq(t.refusedUnasked, N - 1);
        assertEq(t.lost, 0, "the owners who would have approved are never asked");
    }

    // ---------------------------------------------------------------- 2. a trusted shop is taken over

    /// Ten owners list a shop, so it is trusted; the other 90 owners' agents buy from it through open spending.
    /// Then the shop is taken over: from now on, every payment to it is theft. One owner whose vault paid it
    /// finds out and reports it. Then each of the 90 agents makes its next purchase.
    function _takeover(bool shared) internal returns (Tally memory t, uint256 listersStillPaying) {
        address shop = makeAddr("shop");
        for (uint256 i = 0; i < 10; i++) _mandate(i, _one(shop), 2);
        for (uint256 i = 10; i < N; i++) _mandate(i, _none(), 2);
        // before the takeover: a normal day, every agent buys once
        for (uint256 i = 0; i < N; i++) {
            (uint8 status,) = _pay(i, shop, SCAM);
            assertEq(status, 0, "a vouched-for shop is paid without asking");
        }
        // owner #0 finds out. With the Sentinel, a report reaches every vault; alone, it protects only #0.
        vm.prank(owners[0]);
        if (shared) vault.flagPayee(shop);
        else vault.revoke(mandates[0]);
        // the next purchase of every other agent
        for (uint256 i = 1; i < N; i++) {
            (uint8 status,) = _pay(i, shop, SCAM);
            if (status == 0) {
                if (i < 10) listersStillPaying++;
                else {
                    t.paid++;
                    t.lost += SCAM;
                }
            } else if (status == 2) t.refusedUnasked++;
        }
    }

    function test_campaign2_shopTakenOver_isolated() public {
        (Tally memory t, uint256 listers) = _takeover(false);
        console2.log("2. A trusted shop is taken over; one owner finds out. Vaults decide alone:");
        console2.log("   agents that paid it again, of 90 that relied on vouches", t.paid);
        console2.log("   tUSD8 lost", _usd(t.lost));
        console2.log("   owners who listed it themselves and paid again", listers);
        assertEq(t.paid, 90);
    }

    function test_campaign2_shopTakenOver_sentinel() public {
        (Tally memory t, uint256 listers) = _takeover(true);
        console2.log("2. A trusted shop is taken over; one owner finds out. With the Sentinel:");
        console2.log("   agents that paid it again, of 90 that relied on vouches", t.paid);
        console2.log("   refused at once", t.refusedUnasked);
        console2.log("   owners who listed it themselves and paid again", listers);
        assertEq(t.paid, 0);
        assertEq(t.refusedUnasked, 90);
        assertEq(listers, 9, "the owner's own list always wins");
    }

    // ---------------------------------------------------------------- 3. fake owners vouch for the attacker

    /// The attacker makes two owners of its own that list the attacker's address, so it looks trusted. All 100
    /// victims' agents are tricked into paying it, one after another. Victim #9's owner sees the payment in the
    /// audit log and reports it. Two numbers: what each victim can lose at most, and when the campaign stops.
    function test_campaign3_fakeVouches_stopAtTheFirstReport() public {
        address attacker = makeAddr("attacker");
        // two fake owners, each listing the attacker: two vouches
        for (uint256 f = 0; f < 2; f++) {
            (address fake, uint256 fk) = makeAddrAndKey(string.concat("fake-", vm.toString(f)));
            bytes memory key = abi.encodePacked("pq-fake-", vm.toString(f));
            vm.startPrank(fake);
            (, uint64 n0,,,) = vault.account(fake);
            vault.setPqKey(key, pq.fakeSign(key, vault.setPqKeyDigest(fake, keccak256(key), n0)), "");
            (, uint64 nonce,,,) = vault.account(fake);
            TwinSealVault.Mandate memory m = TwinSealVault.Mandate({
                owner: fake,
                agent: makeAddr(string.concat("fake-agent-", vm.toString(f))),
                payeesHash: keccak256(abi.encodePacked(_one(attacker))),
                perPaymentCap: 1,
                dailyCap: 1,
                totalCap: 1,
                approvalThreshold: 1,
                openCap: 0,
                openDailyCap: 0,
                openTrust: 0,
                validUntil: uint64(block.timestamp + 30 days),
                nonce: nonce
            });
            bytes32 d = vault.mandateDigest(m);
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(fk, d);
            vault.createMandate(m, _one(attacker), abi.encodePacked(r, s, v), pq.fakeSign(key, d));
            vm.stopPrank();
        }
        assertEq(sentinel.record(attacker).vouches, 2);

        Tally memory t;
        for (uint256 i = 0; i < N; i++) _mandate(i, _none(), 2);
        for (uint256 i = 0; i < N; i++) {
            // a tricked agent tries to pay more than the cap first: the vault refuses
            (uint8 big,) = _pay(i, attacker, 1e6);
            assertEq(big, 2);
            (uint8 status,) = _pay(i, attacker, SCAM);
            if (status == 0) {
                t.paid++;
                t.lost += SCAM;
            } else {
                t.refusedUnasked++;
            }
            if (i == 9) {
                vm.prank(owners[9]);
                vault.flagPayee(attacker);
            }
        }
        console2.log("3. Two fake owners vouch for the attacker; 100 agents tricked; victim #9 reports:");
        console2.log("   paid before the report", t.paid, " refused after it", t.refusedUnasked);
        console2.log("   tUSD8 lost in all", _usd(t.lost));
        console2.log("   most any one victim lost (tUSD8)", _usd(SCAM));
        assertEq(t.paid, 10);
        assertEq(t.refusedUnasked, 90);
        assertEq(sentinel.record(attacker).flags, 1);
    }
}

# Scam campaigns against 100 owners

What does shared defense buy when one scam hits many agents at once? `contracts/test/Campaign.t.sol` simulates three campaigns against 100 owners on the real vault and Sentinel, then runs each again with vaults that decide alone: same caps, same approval queue, but nothing one owner learns reaches another. The test asserts every number below.

```
forge test --match-contract Campaign -vv
```

![Scam campaigns: vaults alone vs. with the Sentinel](assets/campaign.svg)

| Campaign | Vaults decide alone | With the Sentinel |
|---|---|---|
| **1. One scam address, sent to all 100 agents.** Every agent falls for it. | 100 owners asked to approve; 4 approve by mistake and pay | **1 owner asked**; 99 refused on the spot; **0 paid** |
| **2. A trusted shop is taken over.** 90 agents buy from it on vouches; one owner finds out and reports it. | 90 of 90 pay the new owner of the shop again | **0 of 90 pay**; all refused on their next purchase |
| **3. Two fake owners vouch for the attacker.** All 100 agents are tricked; the 10th victim notices and reports. | (no vouches: every payment waits for an owner, as in campaign 1) | 10 small payments before the report, **90 refused after it**; no victim loses more than 0.02 |

## What each campaign shows

1. **Owners stop being the last line of defense.** Asking every owner works until one owner clicks Approve without reading. With 100 owners and a 4% error rate, four of them pay. In TwinSeal, the first owner who rejects the payment with "reject and flag" protects the other 99. They are never asked, so their mistakes can't happen.
2. **One report protects everyone at once.** A shop everyone trusted turns bad. In a vault that decides alone, the owner who finds out can only protect themself. In TwinSeal, the flag reaches every vault in the same block. The owners who listed the shop themselves still pay it, because a mandate's own list always wins over a flag: other owners can never block what you chose.
3. **Fake trust is bounded.** An attacker can make owners of its own and vouch for itself. That buys it at most the open cap per victim (0.02 here) until the first real owner reports it. After that, every vault refuses it.

## Assumptions

- 100 owners, each with a vault, a mandate and an agent that a fake notice tricks every time. That is the worst case for the vault: the model never resists.
- When asked about a scam, 4 owners in 100 approve it by mistake (owners #24, #49, #74 and #99). Everyone else rejects. `WRONG_EVERY` in the test changes the rate.
- Open spending: 0.02 a payment to payees the owner didn't list, once 2 owners vouch for them. Vaults that decide alone have no vouches, so every unlisted payee waits for the owner.

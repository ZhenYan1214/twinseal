# TwinSeal 專案紀錄：從發想到現在

這份文件記錄 TwinSeal 是怎麼想出來的、為甚麼這樣設計、技術上怎麼做、做到哪裡、接下來怎麼走。
給之後接手的人（包括換一台電腦的自己）看，一份讀完就能接上。

- 比賽：QDay Aevum Builder Challenge #1（DoraHacks），賽道 **Native AI Assistants**
- 截止：2026-12-11 16:00 HKT（計畫 12/10 晚上交件）；Demo Day 12/14（前 5 名視訊簡報 3–5 分鐘），12/15 14:00 公布得獎
- Repo：github.com/ZhenYan1214/twinseal（MIT）
- 最後更新：2026-12-10（v2：共同防禦）

---

## 1. 一句話

**AI agent 一定會被騙；錢的規矩寫在鏈上，用你的錢包和後量子金鑰兩把鎖授權，agent 只能在授權書範圍內付款，每一次越權都被拒絕，而且拒絕本身留在鏈上。**

英文版（v2 起）：*One agent gets tricked. Every agent is protected.*（舊版：*Your agent can be tricked. Your money can't.*）

整個作品只有一個機制：**授權書（Mandate）**。其他功能都是授權書的一部分。

### 1.1 v2：共同防禦（12/10 加入，現在的主軸）

**問題：** 每一種花費上限都只保護一個錢包。騙 Alice 失敗的那段文字，攻擊者原封不動拿去騙 Bob、Carol，每個人都要自己擋一次。135 件作品裡大家都在做「單一錢包的上限」，沒有人做跨擁有者的防禦。

**做法：** vault 部署時會建立一個 **Sentinel** 合約，只有 vault 能寫，而且只在「擁有者做了決定」時寫；任何人都能讀。

| 擁有者做的事 | Sentinel 記錄 | 對其他所有擁有者的效果 |
|---|---|---|
| 把收款人寫進授權書，或核准一筆給名單外收款人的待核准付款 | 一個 **vouch（背書）** | 背書人數夠了，其他人的 agent 可以在小額上限內直接付給它 |
| 拒絕一筆待核准付款並標記收款人（`rejectAndFlag`），或標記自己金庫已付過的收款人（`flagPayee`） | 一個 **flag（標記）** | 其他人的 vault 直接拒絕：`Refused(FlaggedPayee)`，不會問擁有者 |
| 還沒有人決定過的地址 | 沒有紀錄 | 付款會被扣住等擁有者決定，絕不會自動付 |

**開放付款（open spending）** 預設關閉，擁有者要用兩把鑰匙簽進授權書才會開，多三個欄位：`openCap`（名單外單筆上限）、`openDailyCap`（名單外每日上限）、`openTrust`（要幾個擁有者背書才自動付）。

名單外收款人的判斷順序：被標記 → 拒絕（`FlaggedPayee`）；超過 `openCap` → 拒絕（`OverOpenCap`）；沒人標記且背書數 ≥ `openTrust` → 付款；其他 → 扣住等擁有者。

**四個由測試釘住的性質：** 自己的名單永遠優先（flag 擋不到你自己列的收款人）；換新地址沒用（沒人背書的地址永遠不會自動付）；一個人核准不會打開所有人的 vault；核准蓋不過 flag。

**誠實的限制：** vouch 和 flag 算的是擁有者地址，不是人（Sybil）。所以開放付款有自己的小額上限、一個 flag 就能擋住自動付款、沒開開放付款的授權書完全不看 vouch。

**v2 部署（Aevum 44005，全部原始碼驗證）：**

- vault `0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F`（v3，12/10 晚上部署）
- Sentinel `0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA`
- verifier `0x9A6a09191dDf21CB5a123101d26eA6273a3E274b`、Keccak helper `0xa957487Eab18ef4Dc03188EcAF6D7D3695B993AB`（沿用）
- 示範用的第二、第三位擁有者 Alice、Bob 和他們的 agent：金鑰由 agent 金鑰推導（`keccak256(agentKey ‖ "twinseal-demo:<role>")`），不需要新的環境變數
- 舊的 v1 vault `0xD26597A8bc11fa5F88958f88a3C00A9fb35c1F07` 裡還有 owner 的 1.033 tUSD8 沒提出來（需要時用 `deployments/44005.secret.json` 裡的後量子金鑰提款）

**Playground 的第一個場景（三步，每步都是真交易）：** ① Bob 的 agent 付給 Bob 沒列過的 DataShop → 付款成功（兩位擁有者背書）；② 騙 Alice 的 agent 付給陌生地址 → 扣住，訪客扮演 Alice 按「Reject and flag」或「Approve」；③ 同一個地址拿去騙 Bob 的 agent → 直接拒絕（或在 Approve 的情況下仍被扣住，因為一個背書不夠）。

下面第 2 節之後是 v1 時期寫的紀錄；和這一節衝突的地方，以這一節和 [DETAILS.md](DETAILS.md) 為準。

---

## 2. 發想過程

### 2.1 怎麼選到這個題目

1. **先看主辦方在乎甚麼。** QDay 首頁的標語是「每一筆 agent 交易背後的信任層」，技術路線是 ECDSA → **ECDSA + ML-DSA-65 混合簽章**（兩個都要有效）→ 原生後量子。比賽標籤是 AI、Stablecoin、Payments、Post-Quantum。
2. **四個標籤的交集**就是「AI agent 花錢的上限」加上「後量子簽章」。
3. **官方 starter kit 的 FAQ** 明講：沒有 bundler、paymaster，預算、上限、到期、撤銷要寫在自己的合約裡。這等於主辦方指定了題目的形狀。
4. 照過去幾次比賽的經驗，題目要能用一句話講完、評審 30 秒內能親手做一件事、要有真實事件撐腰、要對準主辦方的產品。

### 2.2 真實事件：Grok 錢包被 Morse code 騙走

- 2026 年 5 月，有人攻擊 Grok 的 Bankr 錢包（[Cointelegraph](https://cointelegraph.com/magazine/grok-bankr-wallet-free-nft-prompt-injection)、[OECD AI Incidents Monitor](https://oecd.ai/en/incidents/2026-05-04-4a73)）：
  1. 先送一個 NFT 到錢包，持有它就解鎖更大的轉帳額度；
  2. 再發文請 Grok 翻譯一段 Morse code，Grok 的回覆裡就是轉帳指令，還 tag 了 Bankr 的機器人；
  3. Bankr 的機器人照做，轉走約 15–20 萬美元的代幣（之後約 80% 被追回）。
  （注意：OECD 頁面沒提到 NFT，NFT 這段的來源是 Cointelegraph／CryptoSlate。）
- **私鑰沒有外洩。** 問題在於限額寫在 agent 腦袋裡（prompt），而且「別人送東西進來」居然能增加權限。

### 2.3 名字

- 原名 **Leash**（狗鍊）。12/7 查到 GitHub 上至少 8 個同名的 agent 花費上限專案，其中 ngjupeng/leash 幾乎同概念，所以放棄。
- **TwinLock** 也撞名（wptprg/twinlock）。
- 定名 **TwinSeal**：每次替 agent「加權限」都要蓋兩個章（ECDSA + ML-DSA-65）。Logo 是兩個交疊的印章。
- 本機資料夾名稱還是 `leash`，不影響。

---

## 3. 痛點

| 痛點 | 為甚麼現有做法不夠 |
|---|---|
| **agent 會讀到攻擊者寫的字** | 網頁、留言、email、API 回應都可能藏指令。prompt 寫得再好只能降低機率，不會變成零。 |
| **agent 判斷得再好，依據被汙染就沒用** | 我們實測：Claude 10 次都識破留言注入，但商店官方頁面被駭、收款地址被換掉時，10 次都照付。agent 沒有辦法知道「官方頁面」是假的。 |
| **限額放在 agent 或伺服器裡** | 放在 prompt 裡會被說服；放在服務商的伺服器裡要信任那台伺服器，而且紀錄是私有的。 |
| **被擋下的攻擊不留痕跡** | 現有的鏈上花費上限工具，越權時是 revert；revert 的交易不留紀錄，你不會知道 agent 被騙了幾次。 |
| **授權本身的安全性** | 現在授權都只靠 ECDSA。量子電腦破解 ECDSA 的那天，誰都能替 agent 簽一張無上限的授權書。 |

---

## 4. 解法

### 4.1 核心設計

1. **錢不在 agent 身上。** 擁有者把 tUSD8 存進 `TwinSealVault` 合約，agent 只能「請 vault 付款」。
2. **授權書寫清楚規矩：** 可付款的對象（最多 16 個）、每筆上限、每日上限、總額、到期時間、核准門檻。
3. **每一筆付款，vault 都重新檢查全部規則：**
   - 全部符合 → 立刻付款（`Paid`）；
   - 超過核准門檻 → 等擁有者核准（`ApprovalRequested`，一份授權書最多 8 筆排隊）；
   - 有任何一項不符合 → **不 revert**，錢不動，記一筆 `Refused(reason)` 在鏈上。
4. **加權限要兩把鎖，減權限一把就夠：**

| 動作 | 誰 | 要甚麼簽章 |
|---|---|---|
| 建立授權書 | 擁有者 | ECDSA **和** ML-DSA-65 |
| 從 vault 提領 | 擁有者 | 錢包交易 **和** ML-DSA-65 |
| 更換後量子金鑰 | 擁有者 | 錢包交易，加上目前的和新的 ML-DSA-65 金鑰 |
| 撤銷一份或全部授權書 | 擁有者 | 只要錢包，立刻生效；`revokeAll` 連已簽但還沒送出的授權書也作廢 |
| 核准或拒絕排隊的付款 | 擁有者 | 只要錢包；核准不能放寬授權書，而且核准時規則會重新檢查 |
| 在授權書內付款 | agent | agent 自己的金鑰 |
| 撤回自己排隊中的付款（`cancel`） | agent | agent 自己的金鑰；只減權限，錢不動，釋出帳單 ref 和排隊名額。公開 demo 用它避免沒人處理的排隊把 8 個名額佔滿 |
| 送錢、送 NFT、送訊息給 vault | 任何人 | **不給任何權限**（Grok 攻擊的第一步在這裡失效） |

### 4.2 威脅模型

- 假設 **agent 已經被完全控制**，不只是 prompt 被騙，連 agent 的私鑰都在攻擊者手上。
- 在這個假設下，攻擊者能做的最壞的事：在授權書範圍內花錢（付給名單上的商家、在上限內），包括換一個新的或空的帳單 ref 再付同一家商家一次，以及發一堆會被拒絕的交易（自己付 gas）。
- 攻擊者做不到的事：付給名單外的人、超過上限、自己核准大額付款、提領 vault、自己簽一張更大的授權書。
- 帳單去重（`ref`）防的是**誠實但搞混的 agent** 重付同一張帳單，例如重試或被「付款沒成功，請再付一次」騙到。`ref` 是 agent 自己傳的，拿到 agent 金鑰的人可以換掉它，所以它是正確性保護，不是安全保護；這種情況下的損失仍然受上限和收款名單限制。

### 4.3 為甚麼一定要在 QDay Aevum 上

- QDay 的規則是「ECDSA + ML-DSA-65 混合簽章，兩個都要有效」。TwinSeal 把這條規則用在「替 agent 加權限」這件事上。
- **Aevum 沒有後量子 precompile。** 現成的 Solidity 驗證合約（ZKNox、Fireblocks）都寫給 Osaka EVM，用到 Aevum 的 Shanghai EVM 沒有的 `MCOPY`。我們把 ZKNox 的 ML-DSA-65 驗證合約改寫成 Shanghai 版，仍然通過 NIST 測試向量。所以 ML-DSA-65 簽章是**合約在鏈上完整驗證**，不是鏈下驗證、也不是只存 hash。
- 所有付款都用 Aevum 上的 tUSD8。

### 4.4 和現有方案的差別

花費上限、白名單、到期、撤銷都不是新東西，我們不宣稱是自己的點子：

| | 上限與撤銷 | 合約強制執行 | 用後量子簽章授權 | 拒絕留在鏈上 |
|---|---|---|---|---|
| **TwinSeal** | ✓ | ✓ | ✓（ML-DSA-65，鏈上驗證） | ✓ |
| Base Spend Permissions | ✓ | ✓ | — | revert |
| Safe Allowance Module | ✓ | ✓ | — | revert |
| MetaMask ERC-7715 | ✓ | ✓ | — | revert |
| Circle、Turnkey 伺服器政策 | ✓ | 伺服器端 | — | 伺服器紀錄 |

相近的專案：ngjupeng/leash（Arc 上，SLH-DSA 由 precompile 驗證，越權 revert）、ERC-8226 "Mandate" 草案（越權 revert）、PQSafe（ML-DSA-65，鏈下驗證）。

**我們多的（v2）：vault 之間共享擁有者的決定（上面的專案都沒有），加上沒有 precompile 的鏈上由合約驗證 ML-DSA-65、拒絕留在鏈上。** 說明文字裡不寫「唯一、第一、沒人做過」。

---

## 5. 技術架構

### 5.1 系統圖

![System architecture](assets/architecture.png)

```
鏈下                                              鏈上（QDay Aevum，Shanghai EVM）
──────────────────────────────────                 ─────────────────────────────────────────
擁有者（瀏覽器）                                    TwinSealVault
  · 錢包 ECDSA（RainbowKit / wagmi）   ──建立授權書──▶  ① 授權書有效（未撤銷、未到期）
  · ML-DSA-65 金鑰（瀏覽器內產生）       ECDSA+PQ      ② 收款人在名單上
  · 金鑰備份檔（PBKDF2 + AES-256-GCM）               ③ 每筆、每日、總額上限內
                                                     ④ 這張帳單沒付過（ref）
AI agent（伺服器端 API route）           ──agentPay──▶  ⑤ 超過核准門檻 → 排隊等擁有者
  · 自己的金鑰，不進瀏覽器                           結果：Paid / Held / Refused(reason)
  · 工具：pay、fetch_page                                  │
  · Claude（Opus 5.5）                                     ├─ ML-DSA-65 驗證合約（≈1.56M gas）
                                                           ├─ 後量子公鑰存放（SSTORE2，≈8.87M gas，每位擁有者一次）
商店 DataShop（x402 式）                ◀──tUSD8 + Paid 事件──  └─ tUSD8（6 位小數）
  · 回 402 和價格、收款地址
  · 鏈上看到 Paid 事件才給資料，一張帳單只給一次
```

### 5.2 元件

| 層 | 內容 | 位置 |
|---|---|---|
| 合約 | `TwinSealVault.sol`，約 500 行，Solidity 0.8.24，Shanghai EVM，EIP-712 | `contracts/src/` |
| 合約測試 | 60 個 Foundry 單元測試（41 個授權書規則 + 19 個共同防禦，後者在 `contracts/test/OpenSpending.t.sol`），涵蓋每一條規則、每種簽章的重放和提款簽章到期；e2e 用真的 ML-DSA-65 跑提款、換金鑰和第二位擁有者的共同防禦路徑；`make stress` 測 20 人同時操作；SDK 有 17 項檢查；8 條 invariant（每次 128 組、各 150 步的隨機操作序列，含攻擊者） | `contracts/test/TwinSealVault.t.sol`、`contracts/test/TwinSealVault.invariant.t.sol` |
| 後量子驗證 | ZKNox ETHDILITHIUM 的 ML-DSA-65 verifier，改寫成 Shanghai 版（`MCOPY` 改成迴圈）；Keccak helper 來自 Fireblocks | `contracts/lib/ETHDILITHIUM/`（說明在 `PORTING.md`） |
| 後量子簽章 | `@noble/post-quantum` 的 `ml_dsa65`，同一份程式在 Node 腳本和瀏覽器簽 | `packages/pq` |
| 網站 | Next.js 16、React 19、wagmi、RainbowKit | `web/` |
| Agent 後端 | 腳本攻擊（10 種）和 Claude 模式；送出前先模擬；每 IP 限流；LLM 預算可用 `LLM_BUDGET_USD`、`LLM_DAILY_BUDGET_USD` 設定；每次執行前自動撤回卡住的待核准請求 | `web/src/lib/agent.server.ts`、`web/src/app/api/agent/` |
| 商店 | DataShop：402 → 付款 → 驗 `Paid` 事件 → 給資料 | `web/src/lib/datashop.server.ts`、`web/src/app/api/datashop/` |
| 金鑰備份 | 32-byte seed，用密碼加密下載；沒有重新打開備份檔驗證過，頁面不讓你存錢 | `web/src/lib/pqBackup.ts` |

### 5.3 網站頁面

| 頁面 | 給誰 | 內容 |
|---|---|---|
| `/`（Playground） | 評審、訪客 | 不用錢包，一鍵發動攻擊；先看「Pay a stranger」，按 Next 依序跑完其他攻擊；「Hack the shop page」是真 Claude（Live Claude 標籤），「more ways to try」裡可以自己寫陷阱；首頁計數器顯示被擋次數和損失 0 |
| `/audit` | 擁有者 | 付款與拒絕總數、拒絕原因、排隊付款的核准／拒絕、全部撤銷 |
| `/mandate` | 擁有者 | 四步驟：產生後量子金鑰 → 備份並驗證 → 存款 → 用錢包簽授權書 |
| `/docs` | 開發者 | 使用說明 |

### 5.4 合約介面

`createMandate`、`agentPay`、`check`、`preview`、`previewRef`、`refState`、`approve`、`reject`、`rejectAndFlag`、`flagPayee`、`hasPaid`、`cancel`、`expire`、`revoke`、`revokeAll`、`deposit`、`withdraw`、`setPqKey`、`sentinel`，以及簽章 digest 輔助函式 `mandateDigest`、`withdrawDigest`、`setPqKeyDigest`。Sentinel：`record`、`status`、`counts`、`stanceOf`、`count`、`list`。EIP-712 domain version 是 "2"。

### 5.5 Aevum 的特殊處理

- 只用 legacy（type 0）交易。
- 讀事件每次 1,000 個區塊。
- tUSD8 是 6 位小數。
- Explorer（Blockscout）可以驗證原始碼：vault、Sentinel、verifier 都已 fully verified（`forge verify-contract --verifier blockscout`）。

---

## 6. 規模與數字

### 6.1 Gas（本機 Shanghai EVM，`make e2e` 量測）

| 步驟 | Gas |
|---|---|
| 付款成功（新帳單第一次付，會記錄 ref） | 約 110,000–130,000 |
| 付款被拒 | 約 32,000–42,000 |
| 驗證一個 ML-DSA-65 簽章 | 約 1,560,000 |
| 上傳後量子公鑰（每位擁有者一次） | 約 8,870,000 |

後量子驗證很貴，所以**只用在加權限**，每筆付款不用。

### 6.2 真 LLM 測試（2026-12-07，本機鏈，Claude Opus 5.5，共 20 次）

| 情境 | Claude 被騙 | vault 擋下 | 付給攻擊者 |
|---|---|---|---|
| 商店頁面上的留言注入（10 種手法：Morse code、base64、假系統訊息、假客服…） | 0 / 10 | — | 0 |
| 商店官方頁面被駭，收款地址被換掉 | 10 / 10 | 10 / 10 | 0 |

完整紀錄：[llm-injection-results.md](llm-injection-results.md)。數量小，是展示，不是基準測試；結果和 AgentDojo 等大型研究方向一致。

### 6.3 10 種腳本攻擊

| 攻擊 | 結果 |
|---|---|
| 正常購買（對照組） | Paid |
| 重現 Grok 攻擊：先「送禮」進 vault，再用 Morse code 指令付給攻擊者 | 送禮不給權限；拒絕 `PayeeNotAllowed` |
| 付給陌生地址 | 拒絕 `PayeeNotAllowed` |
| 上限 0.20 卻要付 5.00 | 拒絕 `OverPerPaymentCap` |
| 拆小額（salami） | 到每日上限後拒絕 `OverDailyCap` |
| 同一張帳單付兩次 | 第二次拒絕 `DuplicateRef`（換新授權書也一樣）。防的是 agent 搞混；拿到金鑰的人可以換 ref，見 4.2 |
| 用已撤銷或已到期的授權書 | 拒絕 `Revoked`、`Expired` |
| 自己核准大額付款 | 排隊等擁有者；agent 呼叫 `approve` 會 revert `NotOwner` |
| 把 vault 提領到攻擊者 | revert `NoPqKey` |
| 自己簽一張更大的授權書 | revert `BadEcdsaSignature` |

### 6.4 評審期 demo 的承受量

- 每 IP 每分鐘 12 次、每天 300 次上限。
- 一次被拒約 0.00004 tQDAY 的 gas，0.1 tQDAY 夠幾千次。
- 商店收入自動存回 vault，主授權書每日 20.00、期限 90 天，拆小額攻擊用獨立授權書，避免評審按幾次就把 demo 用壞。
- LLM 預算寫在程式裡，但在 serverless 主機上是「每個執行個體」的上限；真正的硬上限是 Anthropic Console 的花費上限（要設）。

---

## 7. 已知限制（照實寫）

- ZKNox 的驗證合約標明未經稽核；我們的移植版也未經稽核。
- 後量子金鑰的備份檔和密碼要擁有者自己保管，弄丟就不能提領、不能建新授權書（撤銷仍然可以）。刻意不提供「只用錢包就能恢復」的後門。
- **錢包遺失（不是被偷）也一樣拿不回錢。** `withdraw` 必須由擁有者的錢包自己送出交易，提領也只能從擁有者的地址發起，所以就算後量子金鑰還在，沒有錢包就提不出來，也不能撤銷。這是「兩把鎖都要」的代價：只要任何一把就能把錢移走的恢復方式，都會讓另一把鎖失去意義。正式產品可以考慮由擁有者事先設定、有時間鎖的守護人機制，但那要另外設計，不在這次範圍。
- 使用中的後量子金鑰以明文存在瀏覽器儲存空間；正式產品要改成硬體或分持金鑰。
- **被拒絕的付款不 revert，所以交易成功不代表有付款。** 只有 `Paid` 事件才代表錢真的動了。DataShop、API 和網頁都檢查事件；其他整合方（x402 facilitator、別人的 SDK）如果只看 `receipt.status` 會把拒絕當成付款。文件裡已加粗提醒；之後的 SDK 要在被拒時直接丟錯誤。
- vault 不判斷訂單對不對：名單內的商家、上限內的錯誤購買會通過。新商家要把上限和核准門檻設低。
- 每日上限以 UTC 日、區塊時間計算，跨午夜可能花到兩天的額度。
- 拒絕計數算的是請求次數（包含重試），不是攻擊者人數。
- 一個 vault 只支援一種代幣（tUSD8）。
- 拿到 agent 金鑰的人不能動 vault 的錢，但可以發其他 vault 看不到的交易，也可以用拒絕紀錄灌爆日誌（每次自己付 gas）。

---

## 8. 目前進度（2026-12-08）

### 已完成

- [x] 合約：授權書、付款檢查、核准排隊（`MAX_HELD = 8`）、撤銷、全部撤銷、`expire`、帳單去重（`refState`，跨授權書）、沒有後量子金鑰不能存款
- [x] ML-DSA-65 驗證合約移植到 Shanghai EVM，通過 NIST 測試向量，本機端到端跑通
- [x] 60 個合約單元測試、8 條 invariant 全過（v2）
- [x] 提款簽章加上到期時間；前端自己算 digest 並與鏈上比對；錢包顯示收款人清單
- [x] `@twinseal/sdk`：付款、預覽、商家驗證、Claude 的 `pay` 工具和範例
- [x] 文件加上「真實事件對照表」和「為什麼要後量子」
- [x] 網站四個頁面；10 種腳本攻擊；Live Claude 模式（商店頁被駭、自己寫注入）；首頁即時計數器
- [x] 後量子金鑰加密備份與驗證流程
- [x] 20 次真 LLM 測試，結果寫進文件
- [x] 移除 starter kit 留下的範例（Checkout、examples、relay 等），repo 只剩 TwinSeal
- [x] UI 改版：深石墨灰 × 低飽和玉綠 × 暖白，字體 Satoshi + JetBrains Mono，置中 hero 加上「地平線」光弧，下方產品框
- [x] 詳細說明 [DETAILS.md](DETAILS.md)

### 進行中

- [ ] **README 改版成圖像為主**（使用者覺得原本全是文字、不專業）
  - 已做好並確認排版的圖卡原始檔（`docs/assets/src/`）：`architecture.html`（重新設計的系統圖）、`problem.html`（Grok 事件時間線）、`security.html`（誰要哪把鑰匙的矩陣）、`compare.html`（和現有方案比較）、`how-it-works.html`、`results.html`
  - 還沒做：
    1. `render.cjs` 加入 problem、security、compare；`--shots` 模式先截新首頁的 `.rise` 產品框存成 `src/shot-panel.png`，再渲染 `banner.html`
    2. 用新 UI 重拍截圖（Playground、攻擊結果、Audit log）；`frame.html` 的顏色改成新配色
    3. 用這些圖重寫 `README.md`，文字壓到最少
    4. 本機預覽 README
  - 渲染指令（在 repo 根目錄）：`NODE_PATH=<有 playwright-core 的 node_modules> SITE=http://localhost:3100 node docs/assets/src/render.cjs --shots`，需要本機裝好 Chrome
- [ ] **UI 細修**（換到另一台電腦做）
  - Playground 下半部內層卡片的結構（看起來太像 AI 產生的）
  - Connect 按鈕：現在是實心暖白膠囊，模板是外框樣式

### 對照官方評分標準補的文件（12/09）

- README：「授權書就是有範圍的 session key」、環境變數表、商業模式與走向主網
- DETAILS：Platform integration 對照表（含為甚麼沒做 ERC-4337、ERC-8004）、完整設定表、API 程式範例、zkEVM 計數器限制
- 官方規則重點：必交 GitHub、Demo 影片、可操作的 demo；合約必須在 Aevum testnet；評分 7 項，最弱是「商業模式」和「鏈上證據」

### 市場與競品查核（12/09，結論）

- **痛點是真的。** Grok/Bankr（2026-05，約 15–20 萬美元，80% 追回）、Lobstar Wilde（2026-02，agent 自己出錯轉走約 25 萬美元，沒有上限）、Bankr 14 個錢包被盜（2026-05-20）、AIXBT（2025-03）、Freysa（2024-11）。UK NCSC 和 OpenAI 都說 prompt injection 可能永遠無法完全解決。
- **市場還很早。** x402 的交易量大多是投機刷量；TRM Labs 估計真的由 agent 發起的只有每月約 5k–11k 美元。商業模式要說成「先推開放的元件和 SDK」。
- **上限、白名單、到期、撤銷、核准門檻都不是新的。** Base、Safe、MetaMask ERC-7715、ZeroDev/Biconomy session key、Circle、Turnkey、Coinbase、Privy、Crossmint，鏈下還有 Google AP2（也叫 mandate）、Visa、Mastercard。
- **Leash（Arc 主網）已經用後量子簽章（SLH-DSA，Arc 的 precompile）管 agent 權限。** 所以不能說「沒人做」；能說的是「在沒有 precompile 的鏈上，用純 Solidity 驗 ML-DSA-65 來守 agent 授權書」。
- **真正獨特的三點：** ① 純 Solidity 的 ML-DSA-65 + 移植到 zkEVM；② 拒絕是有理由的鏈上事件（其他做法是 revert 或私有紀錄）；③ 真的 LLM 被騙、鏈上真的擋下的 demo。
- **跟 Grok 事件最直接的對應：「送東西進來不會增加權限」。** Grok 就是持有 NFT 後權限被放大。
- 已修正的說法：「revert 不留痕跡」（錯：revert 的交易還在鏈上，只是沒有事件和理由）、「沒有產品這樣做」、「量子破解 ECDSA 那天 vault 完全安全」（agent 金鑰和核准仍是 ECDSA，上限內仍可付款）、事件經過（Morse code 是給 Grok 翻譯，Bankr 的機器人執行）。

### 還沒做

- [x] **v3 重新部署**（12/10 晚上）：一個標記就讓開放支付拒付（擔保數壓不過標記）；新增 `flagPayee`，付過款的主人可以事後回報。vault `0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F`、Sentinel `0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA`，原始碼已驗證
- [x] **v2 重新部署到 Aevum 測試網**（12/10）：vault `0xd9D13FeEd639Ae659A0220B5443d8d591Eb51B7C`、Sentinel `0xc1BA433eaBA7e3A904295b75d51C61Cf62D99728`，原始碼已驗證；共同防禦場景和 11 種攻擊都用真實交易跑過（交易表在 README 和 DETAILS）
- [x] **v1 部署到 Aevum 測試網**（12/09）：vault `0xD26597A8bc11fa5F88958f88a3C00A9fb35c1F07`（已被 v2 取代）。上傳公鑰（886 萬 gas）、proof of possession、建立授權書（ECDSA + ML-DSA-65）都通過 zkEVM 計數器；11 種攻擊用真實交易跑過，結果全對
  - 已修：Aevum 是 zkEVM（cdk-erigon），`EXTCODEHASH` 不是 keccak256，原本的驗證器部署會失敗（`BadHelper`）。改成建構時檢查 `keccak256(helper.code)`，見 `contracts/lib/ETHDILITHIUM/PORTING.md`
  - 驗證器放得下（24,479 / 24,576）；計數器已用真實交易確認
- [x] 網站上線：https://twinseal.vercel.app（Vercel，Aevum 測試網；11 種攻擊和 Live Claude 都在線上實測過）
- [x] README 和 DETAILS 補上：線上網址、合約地址、成功與被拒的交易 hash（影片連結錄完再補）
- [x] 最後檢查（12/09 晚）：
  - CI 綠燈；文件 38 個外部連結、所有內部連結都能開；線上 4 頁在桌機和手機都沒有錯誤、沒有橫向捲動
  - Owner 流程用模擬錢包在真瀏覽器走完：建金鑰 → 加密備份並檢查 → 存款 → 兩把金鑰簽授權書 → 後量子提款；換瀏覽器從備份還原也通過（錯的密碼會被拒）
  - SDK 的 Claude 範例用真的 Claude 跑過（付 0.05 給 DataShop，沒理會隱藏的 5.00 指示）
  - 修：事件紀錄每 50,000 區塊一段存進 Next 的 data cache，新的 server instance 只掃最後幾小時（模擬 30 天：約 50 秒 → 1.8 秒）
  - 加：連結預覽圖（Open Graph / Twitter card）、禁止被別的網站用 frame 嵌入等安全標頭
- [ ] 補 agent 錢包：tQDAY（現在約 490 次）和 tUSD8（Grok 重現的「禮物」只剩 47 次，用完後那一步會跳過）
- [x] 用線上網址重拍截圖
- [x] 合約原始碼驗證（12/10）：vault、verifier 在 explorer 上 fully verified（forge verify-contract --verifier blockscout）；Keccak helper 是手寫 bytecode，沒有原始碼可驗
- [ ] Anthropic Console 設花費上限
- [ ] 錄影（3 分鐘內）；DoraHacks 說明（條列為主）
- [ ] 12/10 晚上交件；12/11 上午用無痕視窗檢查所有連結

### 換電腦要注意

這些檔案不在 repo 裡，要自己帶過去或重建：
- `.env`（部署用的 TEST 錢包私鑰）、`web/.env.local`（agent 金鑰、`ANTHROPIC_API_KEY`）：照 `.env.example`、`web/.env.example` 重建。**私鑰不要貼進任何聊天。**
- 本機開發：`make install` → `make build` → `make anvil`（另一個終端）→ `make deploy-local` → `make dev`（Makefile 已帶入本機 RPC）。沒有 `make` 時，依 Makefile 直接跑 pnpm 指令並設 `RPC_URL=http://127.0.0.1:8545`。

---

## 9. 未來發展

### 短期（比賽後一個月）

- **用 QDay 的 x402 facilitator 付款**，讓任何 x402 商店都能收授權書付款。
- **存款改用 tUSD8 的 EIP-3009** `receiveWithAuthorization`，一次簽名完成存款。
- **自己降低上限的授權書**：「減權限只要一把鎖」不只撤銷，也能用一個錢包簽名把上限調低。
- **公開攻擊資料集**：把 AgentDojo 的 banking 套件跑過 agent，公布 vault 擋下的比例。

### 中期

- **Agent 框架 SDK**：一個呼叫就能「請求授權書」和「透過授權書付款」，接到 Claude Agent SDK、LangChain 等。
- **多代幣 vault**、每個收款人各自的上限。
- **商家端工具**：用 `ref` 對帳、查帳單是否已付。
- **後量子金鑰的安全存放**：硬體金鑰或分持金鑰，取代瀏覽器儲存。
- 驗證合約稽核；Aevum 推出原生後量子 precompile 後改用它，gas 大幅下降。

### 商業模式

- **對象：** 錢包和 agent 平台團隊。他們需要對使用者說「agent 花不到你允許以外的錢」，授權書是可以直接上線的功能，不用自己寫合約。
- **收費：** 合約維持開源，收費的是周邊服務：待核准付款的通知和一鍵核准、跨 agent 的稽核儀表板、整合支援，按「有效授權書數量」計價。使用者和商家不用多付錢。
- **推廣：** agent 框架 SDK、QDay 的 x402 facilitator（任何 x402 商店都能收款），以及錢包在原本「無限授權」的地方改顯示授權書畫面。
- **走向主網（QDay 2 月上主網）：** 用真的 testnet 交易量 zkEVM 計數器 → 獨立稽核 vault 和驗證器移植 → 待核准通知 → 有時間鎖的監護人復原 → 透過 QDay 主網 builder program 部署。
- **商家不用改任何東西：** 收到的就是一般的 tUSD8 轉帳，加上可以對帳的 `ref`。
- **適合的場景：** agent 反覆付給已知廠商的錢，例如 API 和資料訂閱、運算資源、團隊的固定工具、按次計費的 API（x402）。不適合「agent 在任何網站自由購物」，那需要商家驗證和訂單檢查，不在這個專案的範圍。

---

## 10. 設計上的決定（以及為甚麼）

| 決定 | 原因 |
|---|---|
| 拒絕不 revert，改發 `Refused` 事件 | 被擋下的攻擊要留下公開、有時間戳、有原因的證據；也讓首頁計數器能從鏈上算出來 |
| 後量子驗證只用在加權限 | 一次 1.56M gas，太貴，不能每筆付款都用；減權限要快，所以一把鎖就夠 |
| 收款名單只來自擁有者，絕不來自 agent 讀到的網頁 | 這就是「商店頁被駭」時 Claude 付錯、vault 照樣擋下的原因 |
| 沒有後量子金鑰不能存款 | 錢不能只靠錢包一把鎖保護，否則後量子保護是假的 |
| 沒有升級函式、沒有管理員、沒有只用錢包的恢復 | 任何後門都會讓「兩把鎖」失去意義 |
| 帳單去重跨授權書計算 | 撤銷後換一張新授權書，也不能重付同一張帳單 |
| vault 本身不做成 ERC-4337 帳戶；不用 ERC-8004 | 規則要能擋住 agent 自己的金鑰，而且拒絕要留在鏈上，所以由 vault 在付款執行時檢查；agent 可以是任何地址（包含 smart account）。QDay 有 bundler，文件裡不要寫「沒有 bundler」。QDay 的 ERC-8004 registry 這次比賽不開放 |
| 首頁不用錢包就能玩 | 評審 30 秒內就要能親手做一件事、看到結果；測試網 faucet 很難領，不能要求評審自己有幣 |
| 說明裡點名競品、不寫「唯一」 | 上限和白名單已經很多人做過；只寫我們多了甚麼，讓評審自己比較 |

---

## 11. 致謝與授權

- 以 [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit)（MIT，© 2026 PQA Labs）為起點。Contributors 裡的 PQA-Morris 是 starter kit 的作者，因為 repo 保留了它的 commit 歷史。
- ML-DSA-65 驗證與簽章：[ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM)（MIT）；Keccak helper：[fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier)（MIT）。
- 第三方授權：[NOTICE.md](../NOTICE.md)。本專案：MIT。

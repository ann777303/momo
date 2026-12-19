# Unity 版默默

這個資料夾是 Unity 版默默的完整專案。放在 GitHub 上的這份是**正本**：我改的、你改的，都放在這裡合在一起。

每次 `unity` 資料夾有更新推上 GitHub，GitHub 會自動打包成 Windows 版；你電腦上的電腦版默默會在背景下載，等你關掉 Unity 版默默時換成新版。

---

## 一、第一次設定（只要做一次）

### 1. 讓 GitHub 可以幫你打包：設定 Unity 授權

GitHub 的雲端電腦要用你的 Unity 帳號才能打包。設定一次就好：

1. 在你的電腦上打開 Unity Hub，確認已經登入，而且有一個授權（Personal 免費版就可以）。
2. 用檔案總管打開 `C:\ProgramData\Unity\`，找到 `Unity_lic.ulf`。用記事本打開，全選、複製。
   - 看不到 `ProgramData` 的話：檔案總管上方「檢視 → 顯示 → 隱藏的項目」。
3. 打開 https://github.com/ann777303/momo/settings/secrets/actions ，按「**New repository secret**」新增三個：

   | Name | Secret 要填的內容 |
   |---|---|
   | `UNITY_LICENSE` | 剛剛複製的 `Unity_lic.ulf` 全部內容 |
   | `UNITY_EMAIL` | 你的 Unity 帳號 Email |
   | `UNITY_PASSWORD` | 你的 Unity 帳號密碼 |

   - 這三個是存在 GitHub 的加密欄位，只有自動打包看得到，連我也看不到內容。
   - 如果你的 Unity 帳號是用 Google 登入、沒有設密碼，要先到 Unity 帳號設定裡設一個密碼。
4. 到 https://github.com/ann777303/momo/actions ，點左邊「打包 Unity 版默默」→「Run workflow」，試打包一次（第一次大約 15～25 分鐘）。

打包好之後，電腦版默默會在幾分鐘到 4 小時內自己下載，並跳通知「Unity 版默默裝好了」，桌面會多一個「默默 Unity」捷徑。想馬上裝：工作列圖示選單 →「下載 Unity 版默默」。

### 2. 在你的電腦上打開這個專案（想自己改的時候）

1. 安裝 **GitHub Desktop**：https://desktop.github.com ，用你的 GitHub 帳號登入。
2. File → Clone repository → 選 `ann777303/momo` → Clone。
3. 打開 Unity Hub：
   - Installs → Install Editor → 選 **6000.3.31f1**（要跟自動打包同一個版本）。找不到的話到「Archive」或 https://unity.com/releases/editor/archive 下載。
   - Projects → Add → Add project from disk → 選剛剛 clone 下來的 `momo/unity` 資料夾。
4. 打開專案後，按上方選單「默默 → 建立試作場景」。

---

## 二、平常怎麼改（重要）

**改之前：先抓最新的**

打開 GitHub Desktop，按上面的「**Fetch origin**」，有新東西會變成「**Pull origin**」，按下去。這樣你手上就是我最新改的版本。

**改完之後：傳上去**

1. 在 Unity 存檔（Ctrl＋S）。
2. 打開 GitHub Desktop，左邊會列出你改了哪些檔案。
3. 左下角 Summary 打一句說明，例如「頭髮改藍色」，按「**Commit to main**」。
4. 按上面的「**Push origin**」。

推上去之後，GitHub 會自動打包，電腦版默默會自動更新。

**小提醒**

- 一定要先 Pull 再改，改完記得 Push。不然我的修改和你的修改會打架。
- 如果 GitHub Desktop 說有「衝突（conflict）」，先不要亂選，截圖給我看。
- `Library`、`Temp`、`Logs` 這些是 Unity 自動產生的，不會也不需要傳上去。

---

## 三、檔案在哪

| 位置 | 內容 |
|---|---|
| `unity/Assets/Momo/Art` | 所有圖片（換圖從這裡） |
| `unity/Assets/Momo/Animations` | 動畫（建立場景時產生） |
| `unity/Assets/Momo/Scripts` | 程式 |
| `unity/Assets/Momo/說明.md` | 換圖、改動畫、改台詞的方法 |
| 你電腦的 `%LOCALAPPDATA%\MomoUnity\app` | 自動安裝好的 Unity 版默默 |

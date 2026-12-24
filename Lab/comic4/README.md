# 四格漫畫產生器（本機 Claude）

輸入 200 字以內的故事，由**本機已登入的 Claude Code** 拆成起承轉合四格、設計角色，並用 SVG 作畫。對話框由網頁疊上，可以改字、拖曳、調整尾巴方向，最後匯出 PNG、SVG，或做成會動的 GIF。

## 怎麼跑

需求：Node.js 18 以上、已安裝並登入的 Claude Code（`claude` 指令可用）。介面一律用 GitHub Pages：<https://wpohao.github.io/dashboard/Lab/comic4/>

**不用下載**：在終端機（cmd、PowerShell、Terminal 都可以）貼上這一行，再打開上面的網址：

```
node -e "fetch('https://wpohao.github.io/dashboard/Lab/comic4/bridge.mjs').then(r=>r.text()).then(t=>import('data:text/javascript,'+encodeURIComponent(t)))"
```

**有這個資料夾時**：雙擊 `start.cmd`，它會啟動橋接程式並打開 GitHub 網頁。離線開發時也可以開 <http://127.0.0.1:8790/> 使用本機這份 `index.html`。

第一次從 GitHub 網頁連本機時，Chrome 會詢問是否允許存取區域網路，按允許即可。沒有啟動橋接程式時只能看範例作品。

做不到「打開網頁就能用」：瀏覽器不能啟動本機程式，也碰不到本機的 `claude`，一定要有一個本機程式先跑起來。

## 架構

```
網頁 index.html ──POST /comic──▶ bridge.mjs（127.0.0.1:8790）──stdin──▶ claude -p
                                                                    --json-schema（固定 4 格結構）
                                                                    --tools ""（不給任何工具）
                                                                    --setting-sources ""（不載入個人設定與 CLAUDE.md）
```

- Claude 回傳：標題、角色、`defs`（每個角色每種表情一個 `<symbol>`，讓四格裡的角色長得一樣）、每格的 `art`（SVG 片段，不含對白）與 `bubbles`（文字與座標）。
- 對白不畫進圖裡，而是由網頁另外繪製，所以繁體中文不會變亂碼，也能直接修改。
- 網頁會先清理 Claude 產生的 SVG（移除 script、外部連結、事件屬性等）再顯示。

## GIF 動畫

工具列的「🎞 GIF」把目前的作品做成逐格播放的動畫，可選尺寸、速度、要不要標題片頭。

- 全部在瀏覽器內完成，**不需要橋接程式，也不花 Claude 額度**；範例、舊作品、改過的對白都能轉。
- 動作由現有資料推得：角色依 symbol 的表情動作（開心跳、生氣抖、難過晃、驚訝彈起），對話框依 `bubbles` 的順序從說話者嘴邊彈出，說話時角色會跟著動；24px 以上的音效字會跳動。
- 編碼器寫在頁面內，沒有外部套件：全片共用 255 色色盤，每張只寫有變動的區域。

## 安全設計

- 只監聽 `127.0.0.1`，不對外開放。
- `POST /comic` 只接受白名單來源：`127.0.0.1`／`localhost` 與 `https://wpohao.github.io`；其他網站無法借用你的 Claude 額度。
- 一次只處理一則，超過 6 分鐘自動中止；網頁按「取消」時也會停掉 `claude`。

## 耗時（2026-12-21～22 實測，各只測一則）

| 模型 | 一則四格 |
|---|---|
| Opus（Claude Code 預設） | 約 2 分鐘 |
| Sonnet | 約 1 分鐘 |
| Haiku | 約 1.5 分鐘（沒有比較快） |

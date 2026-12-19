using UnityEngine;
using UnityEngine.UI;

namespace Momo
{
    /// <summary>
    /// 聊天視窗：打字給默默，回覆由背景的默默網頁（你的 Claude 帳號）產生。
    /// 外觀（顏色、大小、字型）都可以直接在場景裡的「聊天視窗」物件上改。
    /// </summary>
    public class ChatPanel : MonoBehaviour
    {
        public static ChatPanel Instance { get; private set; }

        public RectTransform panel;
        public Text title;
        public Text log;
        public ScrollRect scroll;
        public InputField input;
        public Button sendButton;
        public Button closeButton;
        public PetController pet;

        [Tooltip("聊天紀錄最多保留幾個字（太長會從前面刪掉）")]
        public int maxLogChars = 12000;
        [Tooltip("回覆在頭上泡泡最多顯示幾個字")]
        public int bubbleChars = 60;
        public Color userColor = new Color32(100, 41, 47, 255);

        public bool IsOpen => panel != null && panel.gameObject.activeSelf;

        void Awake()
        {
            Instance = this;
            if (panel != null) panel.gameObject.SetActive(false);
        }

        void Start()
        {
            var f = MomoFont.Get();
            foreach (var t in GetComponentsInChildren<Text>(true)) if (t.font == null || t.font.name.Contains("LegacyRuntime") || t.font.name == "Arial") t.font = f;
            if (sendButton != null) sendButton.onClick.AddListener(Send);
            if (closeButton != null) closeButton.onClick.AddListener(Close);
            if (input != null)
            {
                input.lineType = InputField.LineType.MultiLineSubmit;
                input.onEndEdit.AddListener(_ => { if (EnterPressed()) Send(); });
            }
            if (log != null && string.IsNullOrEmpty(log.text)) log.text = "";
        }

        static bool EnterPressed()
        {
#if ENABLE_INPUT_SYSTEM
            var k = UnityEngine.InputSystem.Keyboard.current;
            return k != null && (k.enterKey.wasPressedThisFrame || k.numpadEnterKey.wasPressedThisFrame);
#else
            return Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter);
#endif
        }

        public void Open()
        {
            if (panel == null) return;
            panel.gameObject.SetActive(true);
            PlaceNearPet();
            UpdateTitle();
            if (input != null) { input.ActivateInputField(); input.Select(); }
            var link = MomoLink.Instance;
            if (link != null && !link.Connected && string.IsNullOrEmpty(log.text))
                Append(null, "（正在連電腦版默默…第一次要在它的主視窗登入 Claude。右鍵選單有「登入 Claude」。）");
        }

        public void Close()
        {
            if (panel != null) panel.gameObject.SetActive(false);
        }

        public void Toggle() { if (IsOpen) Close(); else Open(); }

        public bool ContainsScreen(Vector2 screen)
        {
            return IsOpen && RectTransformUtility.RectangleContainsScreenPoint(panel, screen, null);
        }

        void PlaceNearPet()
        {
            if (pet == null) return;
            var cam = PixelCamera.Instance != null ? PixelCamera.Instance.Cam : Camera.main;
            var b = pet.VisualBounds;
            Vector3 head = cam.WorldToScreenPoint(new Vector3(b.center.x, b.max.y, 0f));
            Vector2 size = panel.rect.size;
            // 優先放在默默左邊，靠近她的頭
            float x = head.x - size.x * 0.5f - 160f;
            float y = head.y + 40f;
            x = Mathf.Clamp(x, size.x * panel.pivot.x + 8f, Screen.width - size.x * (1f - panel.pivot.x) - 8f);
            y = Mathf.Clamp(y, size.y * panel.pivot.y + 8f, Screen.height - size.y * (1f - panel.pivot.y) - 8f);
            panel.position = new Vector3(Mathf.Round(x), Mathf.Round(y), 0f);
        }

        void UpdateTitle()
        {
            if (title == null) return;
            var link = MomoLink.Instance;
            string name = link != null && !string.IsNullOrEmpty(link.CharacterName) ? link.CharacterName : "默默";
            string state = link == null ? "" : !link.Connected ? "（未連線）" : !link.Online ? "（離線）" : !link.Ready ? "（等待登入）" : link.Talking ? "（思考中…）" : "";
            title.text = "跟 " + name + " 聊天" + state;
        }

        void Update()
        {
            if (!IsOpen) return;
            UpdateTitle();
#if ENABLE_LEGACY_INPUT_MANAGER
            // 讓注音、倉頡等輸入法的選字窗出現在輸入框旁邊
            if (input != null && input.isFocused)
            {
                Input.imeCompositionMode = IMECompositionMode.On;
                var r = (RectTransform)input.transform;
                Vector3[] c = new Vector3[4];
                r.GetWorldCorners(c);
                Input.compositionCursorPos = new Vector2(c[0].x, Screen.height - c[0].y);
            }
#endif
        }

        public void Send()
        {
            if (input == null) return;
            string text = input.text.Trim();
            if (string.IsNullOrEmpty(text)) { input.ActivateInputField(); return; }
            var link = MomoLink.Instance;
            if (link != null && link.Talking) return;

            input.text = "";
            Append("你", text);
            if (pet != null) { pet.SetState(PetState.Happy, 1.2f); pet.Say("嗯……讓我想想。", 3f); }

            if (link == null) { Append(null, "（場景裡少了 Momo Link，沒辦法聊天）"); return; }
            link.Talk(text, (reply, ok) =>
            {
                Append(ok ? NameOrDefault() : null, reply);
                if (pet != null)
                {
                    string shortLine = reply.Replace("\n", " ").Trim();
                    if (shortLine.Length > bubbleChars) shortLine = shortLine.Substring(0, bubbleChars) + "…";
                    pet.SetState(ok ? PetState.Happy : PetState.Surprised, 1.4f);
                    pet.Say(shortLine, 6f);
                }
                if (IsOpen && input != null) input.ActivateInputField();
            });
            input.ActivateInputField();
        }

        string NameOrDefault()
        {
            var link = MomoLink.Instance;
            return link != null && !string.IsNullOrEmpty(link.CharacterName) ? link.CharacterName : "默默";
        }

        void Append(string who, string text)
        {
            if (log == null) return;
            string line = who == null
                ? "<color=#8a7f76>" + Escape(text) + "</color>"
                : who == "你"
                    ? "<color=#" + ColorUtility.ToHtmlStringRGB(userColor) + "><b>你</b></color>　" + Escape(text)
                    : "<b>" + Escape(who) + "</b>　" + Escape(text);
            string all = string.IsNullOrEmpty(log.text) ? line : log.text + "\n\n" + line;
            if (all.Length > maxLogChars)
            {
                int cut = all.IndexOf("\n\n", all.Length - maxLogChars);
                all = cut > 0 ? all.Substring(cut + 2) : all.Substring(all.Length - maxLogChars);
            }
            log.text = all;
            Canvas.ForceUpdateCanvases();
            if (scroll != null) scroll.verticalNormalizedPosition = 0f;
        }

        // Rich Text 會把 < > 當成標籤，先換成全形避免跑版
        static string Escape(string s) => (s ?? "").Replace("<", "＜").Replace(">", "＞");
    }
}

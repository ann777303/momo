using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 右鍵選單（用 Unity 的 OnGUI 畫，簡單好改）。
    /// 想加項目：在 OnGUI 裡多加一個 Item("名稱")。
    /// 顏色在下面 Inspector 的欄位改。
    /// </summary>
    public class PetMenu : MonoBehaviour
    {
        public DesktopInteraction desktop;
        public PetController pet;
        public RoomController room;

        [Header("外觀")]
        public Color background = new Color32(248, 247, 244, 255);
        public Color border = new Color32(58, 42, 48, 255);
        public Color hover = new Color32(156, 74, 82, 255);
        public Color textColor = new Color32(58, 42, 48, 255);
        public int fontSize = 18;
        public float width = 200f;
        public float itemHeight = 34f;

        public bool IsOpen { get; private set; }

        Vector2 anchor;      // OnGUI 座標（左上角是 0,0）
        Rect rect;
        GUIStyle itemStyle, boxStyle;
        Texture2D bgTex, borderTex, hoverTex;
        int count;

        public void OpenAt(Vector2 screen)
        {
            IsOpen = true;
            anchor = new Vector2(screen.x, Screen.height - screen.y);
            rect = new Rect(anchor.x, anchor.y, width, itemHeight * 10 + 12); // 先估一個大小，畫過一次就準了
        }

        public void Close() { IsOpen = false; }

        /// <summary>screen 是 Unity 螢幕座標（左下角 0,0）。</summary>
        public bool ContainsScreen(Vector2 screen)
        {
            return IsOpen && rect.Contains(new Vector2(screen.x, Screen.height - screen.y));
        }

        static Texture2D Solid(Color c)
        {
            var t = new Texture2D(1, 1) { hideFlags = HideFlags.HideAndDontSave };
            t.SetPixel(0, 0, c);
            t.Apply();
            return t;
        }

        void EnsureStyles()
        {
            if (itemStyle != null) return;
            bgTex = Solid(background);
            borderTex = Solid(border);
            hoverTex = Solid(hover);
            itemStyle = new GUIStyle(GUI.skin.label)
            {
                font = MomoFont.Get(),
                fontSize = fontSize,
                alignment = TextAnchor.MiddleLeft,
                padding = new RectOffset(16, 12, 0, 0),
            };
            itemStyle.normal.textColor = textColor;
            itemStyle.hover.background = hoverTex;
            itemStyle.hover.textColor = Color.white;
            itemStyle.active.background = hoverTex;
            itemStyle.active.textColor = Color.white;
            boxStyle = new GUIStyle { normal = { background = bgTex } };
        }

        void OnGUI()
        {
            if (!IsOpen) return;
            EnsureStyles();
            GUI.depth = -100;

            float h = count > 0 ? count * itemHeight + 12 : rect.height;
            float x = Mathf.Min(anchor.x, Screen.width - width - 4);
            float y = anchor.y - h; // 往上長，避免被工作列擋住
            if (y < 4) y = Mathf.Min(anchor.y, Screen.height - h - 4);
            rect = new Rect(x, y, width, h);

            GUI.DrawTexture(new Rect(rect.x + 4, rect.y + 4, rect.width, rect.height), borderTex); // 硬陰影
            GUI.DrawTexture(rect, borderTex);
            GUI.Box(new Rect(rect.x + 2, rect.y + 2, rect.width - 4, rect.height - 4), GUIContent.none, boxStyle);

            int i = 0;
            bool roomOpen = room != null && room.IsOpen;
            bool sleeping = pet != null && pet.State == PetState.Sleep;
            int scale = PixelCamera.Instance != null ? PixelCamera.Instance.scale : 3;

            bool chatOpen = ChatPanel.Instance != null && ChatPanel.Instance.IsOpen;
            if (ChatPanel.Instance != null && Item(ref i, chatOpen ? "收起聊天" : "跟她聊天")) ChatPanel.Instance.Toggle();
            if (Item(ref i, roomOpen ? "收起房間" : "打開房間")) desktop.ToggleRoom();
            if (roomOpen && Item(ref i, desktop.EditMode ? "✓ 佈置模式（拖家具）" : "佈置模式（拖家具）")) desktop.EditMode = !desktop.EditMode;
            if (Item(ref i, sleeping ? "叫她起床" : "讓她睡覺")) { if (sleeping) pet.WakeUp(); else pet.Sleep(); }
            if (Item(ref i, "變大（目前 " + scale + " 倍）") && PixelCamera.Instance != null) PixelCamera.Instance.SetScale(scale + 1);
            if (Item(ref i, "變小") && PixelCamera.Instance != null) PixelCamera.Instance.SetScale(scale - 1);
            if (Item(ref i, "回到右下角")) pet.ResetToCorner();
            if (Item(ref i, "重設所有位置")) desktop.ResetEverything();
            if (MomoLink.Instance != null && Item(ref i, LoginLabel())) MomoLink.Instance.ShowLogin(msg => pet.Say(msg, 8f));
            if (Item(ref i, "結束默默")) Quit();
            count = i;
        }

        static string LoginLabel()
        {
            var l = MomoLink.Instance;
            if (l == null || !l.Connected) return "登入 Claude（打開電腦版）";
            return l.Ready ? "打開電腦版主視窗" : "登入 Claude";
        }

        bool Item(ref int i, string label)
        {
            var r = new Rect(rect.x + 2, rect.y + 6 + i * itemHeight, rect.width - 4, itemHeight);
            i++;
            if (GUI.Button(r, label, itemStyle))
            {
                Close();
                return true;
            }
            return false;
        }

        void Quit()
        {
            MomoSave.Save();
#if UNITY_EDITOR
            UnityEditor.EditorApplication.isPlaying = false;
#else
            Application.Quit();
#endif
        }

        void OnDestroy()
        {
            if (bgTex != null) Destroy(bgTex);
            if (borderTex != null) Destroy(borderTex);
            if (hoverTex != null) Destroy(hoverTex);
        }
    }
}

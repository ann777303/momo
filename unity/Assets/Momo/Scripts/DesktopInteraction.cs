using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 統一處理滑鼠：決定視窗要不要點穿、點到誰、拖曳誰。
    ///
    /// 左鍵點默默：戳她　　雙擊默默：打開／收起房間
    /// 拖曳默默：抓起來，放開會掉下去
    /// 滑鼠在默默頭上來回移動（或滾輪）：摸頭
    /// 拖曳房間：整個房間移動　　佈置模式下拖曳家具：移動家具
    /// 右鍵：選單
    /// </summary>
    public class DesktopInteraction : MonoBehaviour
    {
        public PetController pet;
        public RoomController room;
        public PetMenu menu;
        public TransparentWindow window;

        [Tooltip("按下後移動超過幾個像素算拖曳")]
        public float dragThreshold = 6f;
        [Tooltip("兩次點擊間隔幾秒內算雙擊")]
        public float doubleClickSeconds = 0.35f;
        [Tooltip("摸頭要來回幾次才算")]
        public int rubTurnsNeeded = 3;

        public bool EditMode { get; set; }

        enum Target { None, Pet, Item, Room }

        Camera cam;
        Target pressTarget;
        bool pressing;
        bool dragging;
        Vector2 pressScreen;
        RoomItem pressItem;
        Vector3 grabOffset;
        float lastPetClick = -10f;

        // 摸頭偵測
        float lastRubX;
        int rubDir;
        int rubTurns;
        float rubStart;

        void Awake()
        {
            if (room != null) room.gameObject.SetActive(MomoSave.Data.roomOpen);
        }

        void Start()
        {
            cam = PixelCamera.Instance != null ? PixelCamera.Instance.Cam : Camera.main;
        }

        void Update()
        {
            if (cam == null) return;
            Physics2D.SyncTransforms();

            Vector2 sp = InputBridge.MousePosition;
            Vector3 wp = cam.ScreenToWorldPoint(new Vector3(sp.x, sp.y, -cam.transform.position.z));
            wp.z = 0f;

            bool overMenu = menu != null && menu.ContainsScreen(sp);
            bool overChat = ChatPanel.Instance != null && ChatPanel.Instance.ContainsScreen(sp);
            Target hover = HitTest(wp, out RoomItem hoverItem);

            if (window != null) window.SetClickThrough(!(pressing || overMenu || overChat || hover != Target.None));

            if ((overMenu || overChat) && !pressing) return; // 選單和聊天視窗自己處理點擊

            if (InputBridge.RightDown && hover != Target.None)
            {
                if (menu != null) menu.OpenAt(sp);
                return;
            }

            if (InputBridge.LeftDown)
            {
                if (menu != null && menu.IsOpen) menu.Close();
                if (hover != Target.None)
                {
                    pressing = true;
                    dragging = false;
                    pressTarget = hover;
                    pressItem = hoverItem;
                    pressScreen = sp;
                }
            }

            if (pressing && InputBridge.LeftHeld)
            {
                if (!dragging && (sp - pressScreen).sqrMagnitude > dragThreshold * dragThreshold)
                {
                    dragging = true;
                    BeginDrag(wp);
                }
                if (dragging) DragTo(wp);
            }

            if (pressing && InputBridge.LeftUp)
            {
                if (dragging) EndDrag();
                else if (pressTarget == Target.Pet)
                {
                    if (Time.time - lastPetClick <= doubleClickSeconds)
                    {
                        lastPetClick = -10f;
                        if (room != null) room.SetOpen(!room.IsOpen);
                    }
                    else
                    {
                        lastPetClick = Time.time;
                        pet.Poke();
                    }
                }
                pressing = false;
                dragging = false;
                pressItem = null;
            }

            if (!pressing && hover == Target.Pet)
            {
                DetectRub(sp.x);
                if (Mathf.Abs(InputBridge.Scroll) > 0.01f) pet.Pat();
            }
            else rubTurns = 0;
        }

        Target HitTest(Vector3 wp, out RoomItem item)
        {
            item = null;
            var hits = Physics2D.OverlapPointAll(wp);
            Target best = Target.None;
            int bestOrder = int.MinValue;
            foreach (var h in hits)
            {
                if (pet != null && h.gameObject == pet.gameObject) return Target.Pet;
                var ri = h.GetComponent<RoomItem>();
                if (ri != null)
                {
                    var sr = ri.GetComponent<SpriteRenderer>();
                    int order = sr != null ? sr.sortingOrder : 0;
                    if (order > bestOrder) { bestOrder = order; best = Target.Item; item = ri; }
                }
                else if (best == Target.None && room != null && h.transform.IsChildOf(room.transform))
                    best = Target.Room;
            }
            // 不是佈置模式時，按在家具上等於拖整個房間
            if (best == Target.Item && !EditMode) best = Target.Room;
            return best;
        }

        void BeginDrag(Vector3 wp)
        {
            switch (pressTarget)
            {
                case Target.Pet:
                    pet.BeginDrag(wp);
                    break;
                case Target.Item:
                    grabOffset = pressItem.transform.position - wp;
                    break;
                case Target.Room:
                    grabOffset = room.transform.position - wp;
                    break;
            }
        }

        void DragTo(Vector3 wp)
        {
            switch (pressTarget)
            {
                case Target.Pet:
                    pet.DragTo(wp);
                    break;
                case Target.Item:
                    var b = room.Bounds;
                    var p = wp + grabOffset;
                    p.x = Mathf.Clamp(p.x, b.min.x, b.max.x);
                    p.y = Mathf.Clamp(p.y, b.min.y, b.max.y);
                    pressItem.transform.position = new Vector3(p.x, p.y, 0f);
                    break;
                case Target.Room:
                    Vector3 before = room.transform.position;
                    room.MoveTo(wp + grabOffset);
                    // 默默在房間裡就跟著一起移動
                    if (!pet.Dragging) pet.transform.position += room.transform.position - before;
                    break;
            }
        }

        void EndDrag()
        {
            switch (pressTarget)
            {
                case Target.Pet: pet.EndDrag(); break;
                case Target.Item: pressItem.SavePosition(); break;
                case Target.Room: room.SavePosition(); break;
            }
        }

        void DetectRub(float x)
        {
            float dx = x - lastRubX;
            lastRubX = x;
            if (Mathf.Abs(dx) < 2f) return;
            int dir = dx > 0 ? 1 : -1;
            if (dir != rubDir)
            {
                if (rubTurns == 0 || Time.time - rubStart > 1.5f) { rubTurns = 0; rubStart = Time.time; }
                rubDir = dir;
                rubTurns++;
                if (rubTurns >= rubTurnsNeeded)
                {
                    rubTurns = 0;
                    pet.Pat();
                }
            }
        }

        // ---------- 給選單用 ----------

        public void ToggleRoom()
        {
            if (room != null) room.SetOpen(!room.IsOpen);
        }

        public void ResetEverything()
        {
            MomoSave.Reset();
            if (room != null)
            {
                bool wasOpen = room.IsOpen;
                if (!wasOpen) room.gameObject.SetActive(true);
                room.ResetLayout();
                if (!wasOpen) room.gameObject.SetActive(false);
                MomoSave.Data.roomOpen = wasOpen;
                MomoSave.Save();
            }
            pet.ResetToCorner();
        }
    }
}

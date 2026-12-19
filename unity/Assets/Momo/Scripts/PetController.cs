using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 要跟 Animator 裡的 State 參數對應：0 待機、1 走路、2 被抓、3 嚇到、4 開心、5 睡覺。
    /// 想加新狀態：這裡加一個數字，Animator 裡加一個 State == 新數字 的轉換。
    /// </summary>
    public enum PetState { Idle = 0, Walk = 1, Drag = 2, Surprised = 3, Happy = 4, Sleep = 5 }

    /// <summary>默默本人：走來走去、被戳、被摸、被抓起來、睡覺。</summary>
    [RequireComponent(typeof(SpriteRenderer))]
    public class PetController : MonoBehaviour
    {
        [Header("連結")]
        public SpeechBubble bubble;
        public RoomController room;
        public Sprite heartSprite;

        [Header("動作")]
        [Tooltip("走路速度（每秒幾個單位，1 單位 = 16 像素）")]
        public float walkSpeed = 1.6f;
        [Tooltip("掉落的重力")]
        public float gravity = -40f;
        [Tooltip("待機多久會想走動（秒，隨機範圍）")]
        public Vector2 idleSeconds = new Vector2(2f, 6f);
        [Range(0f, 1f)] public float walkChance = 0.6f;
        [Tooltip("多久沒理她會睡著（秒）")]
        public float sleepAfterSeconds = 120f;
        [Tooltip("自言自語的間隔（秒，隨機範圍）")]
        public Vector2 chatterSeconds = new Vector2(40f, 90f);

        [Header("台詞（每行一句，隨機挑）")]
        [TextArea(3, 6)] public string[] pokeLines = { "嗯？", "怎麼了？", "戳我做什麼啦…", "我在喔。", "今天也一起加油吧。" };
        [TextArea(3, 6)] public string[] patLines = { "嘿嘿…", "再摸一下也可以。", "好舒服～" };
        [TextArea(3, 6)] public string[] idleLines = { "（發呆中）", "要不要休息一下？", "記得喝水喔。", "我在旁邊陪你。" };
        [TextArea(3, 6)] public string[] wakeLines = { "嗚…我睡著了嗎？", "早安…？" };
        [TextArea(3, 6)] public string[] landLines = { "哇！", "輕一點啦！" };
        [TextArea(3, 6)] public string[] roomOpenLines = { "歡迎來我房間！" };
        [TextArea(3, 6)] public string[] roomCloseLines = { "我出來陪你了。" };
        public string firstLine = "雙擊我可以打開房間喔。右鍵有選單。";

        public PetState State { get; private set; }
        public bool Dragging { get; private set; }

        Animator anim;
        SpriteRenderer sr;
        float stateUntil;
        float targetX;
        float vy;
        bool airborne;
        float lastInteract;
        float nextChatter;
        float nextPatLine;
        Vector3 dragOffset;
        Vector3 lastDragPos;

        public static PetController Instance { get; private set; }

        void Awake()
        {
            Instance = this;
            anim = GetComponent<Animator>();
            sr = GetComponent<SpriteRenderer>();
        }

        void Start()
        {
            var a = Area();
            float x = MomoSave.Data.hasPet ? MomoSave.Data.petX : a.max - 1f;
            transform.position = new Vector3(Mathf.Clamp(x, a.min, a.max), a.ground, 0f);
            lastInteract = Time.time;
            nextChatter = Time.time + Random.Range(chatterSeconds.x, chatterSeconds.y);
            SetState(PetState.Idle, Random.Range(idleSeconds.x, idleSeconds.y));
            if (!MomoSave.Data.greeted)
            {
                MomoSave.Data.greeted = true;
                MomoSave.Save();
                Say(firstLine, 6f);
            }
        }

        /// <summary>現在能走動的範圍：房間打開時是房間地板，否則是桌面底部（工作列上緣）。</summary>
        public (float min, float max, float ground) Area()
        {
            float half = sr != null && sr.sprite != null ? sr.sprite.bounds.extents.x * transform.localScale.x : 1.5f;
            if (room != null && room.IsOpen)
            {
                var f = room.FloorArea();
                return (f.min + half, f.max - half, f.ground);
            }
            var r = PixelCamera.Instance != null ? PixelCamera.Instance.WorldRect : new Rect(-8, -5, 16, 10);
            return (r.xMin + half, r.xMax - half, r.yMin);
        }

        void Update()
        {
            if (Dragging) return;
            var a = Area();
            Vector3 p = transform.position;

            if (airborne)
            {
                vy += gravity * Time.deltaTime;
                p.y += vy * Time.deltaTime;
                p.x = Mathf.Clamp(p.x, a.min, a.max);
                if (p.y <= a.ground)
                {
                    p.y = a.ground;
                    airborne = false;
                    SetState(PetState.Surprised, 0.7f);
                    if (vy < -12f) Say(Pick(landLines));
                    vy = 0f;
                    SavePosition(p.x);
                }
                transform.position = p;
                UpdateSorting();
                return;
            }

            switch (State)
            {
                case PetState.Idle:
                    if (Time.time >= stateUntil)
                    {
                        if (Random.value < walkChance)
                        {
                            targetX = Random.Range(a.min, a.max);
                            SetState(PetState.Walk, 999f);
                        }
                        else SetState(PetState.Idle, Random.Range(idleSeconds.x, idleSeconds.y));
                    }
                    break;
                case PetState.Walk:
                    float step = walkSpeed * Time.deltaTime;
                    if (Mathf.Abs(targetX - p.x) <= step)
                    {
                        p.x = targetX;
                        SetState(PetState.Idle, Random.Range(idleSeconds.x, idleSeconds.y));
                        SavePosition(p.x);
                    }
                    else
                    {
                        float dir = Mathf.Sign(targetX - p.x);
                        p.x += dir * step;
                        sr.flipX = dir < 0;
                    }
                    break;
                case PetState.Surprised:
                case PetState.Happy:
                case PetState.Drag:
                    if (Time.time >= stateUntil) SetState(PetState.Idle, Random.Range(idleSeconds.x, idleSeconds.y));
                    break;
                case PetState.Sleep:
                    break;
            }

            if (State != PetState.Sleep && Time.time - lastInteract > sleepAfterSeconds)
                SetState(PetState.Sleep, 0f);

            if (State != PetState.Sleep && Time.time >= nextChatter)
            {
                nextChatter = Time.time + Random.Range(chatterSeconds.x, chatterSeconds.y);
                Say(Pick(idleLines));
            }

            // 房間被拖走或打開關上時，離開地面就掉下去
            p.x = Mathf.Clamp(p.x, a.min, a.max);
            if (p.y > a.ground + 0.01f) { airborne = true; vy = 0f; }
            else p.y = a.ground;
            transform.position = p;
            UpdateSorting();
        }

        void UpdateSorting()
        {
            // 在房間裡時依照 y 排前後，跟家具一樣（越下面越前面）
            sr.sortingOrder = room != null && room.IsOpen ? RoomItem.OrderForY(transform.position.y) + 1 : 100;
        }

        public void SetState(PetState s, float duration)
        {
            State = s;
            stateUntil = Time.time + duration;
            if (anim != null && anim.runtimeAnimatorController != null) anim.SetInteger("State", (int)s);
        }

        void Interacted()
        {
            lastInteract = Time.time;
        }

        // ---------- 互動（由 DesktopInteraction 呼叫） ----------

        public void Poke()
        {
            bool wasSleeping = State == PetState.Sleep;
            Interacted();
            SetState(PetState.Surprised, 0.9f);
            Say(Pick(wasSleeping ? wakeLines : pokeLines));
        }

        public void Pat()
        {
            bool wasSleeping = State == PetState.Sleep;
            Interacted();
            if (wasSleeping) { SetState(PetState.Surprised, 0.9f); Say(Pick(wakeLines)); return; }
            SetState(PetState.Happy, 1.4f);
            SpawnHeart();
            if (Time.time >= nextPatLine)
            {
                nextPatLine = Time.time + 4f;
                Say(Pick(patLines));
            }
        }

        public void BeginDrag(Vector3 world)
        {
            Interacted();
            Dragging = true;
            airborne = false;
            dragOffset = transform.position - world;
            dragOffset.z = 0f;
            lastDragPos = transform.position;
            SetState(PetState.Drag, 999f);
            sr.sortingOrder = 500;
        }

        public void DragTo(Vector3 world)
        {
            var p = world + dragOffset;
            p.z = 0f;
            if (Time.deltaTime > 0f) sr.flipX = p.x < lastDragPos.x - 0.01f ? true : (p.x > lastDragPos.x + 0.01f ? false : sr.flipX);
            lastDragPos = p;
            transform.position = p;
        }

        public void EndDrag()
        {
            Dragging = false;
            airborne = true;
            vy = 0f;
            Interacted();
        }

        /// <summary>房間打開或關上時，把默默搬過去。</summary>
        public void OnRoomToggled(bool open)
        {
            Interacted();
            var a = Area();
            float x = open && room != null ? room.transform.position.x : transform.position.x;
            transform.position = new Vector3(Mathf.Clamp(x, a.min, a.max), a.ground + 2f, 0f);
            airborne = true;
            vy = 0f;
            Say(Pick(open ? roomOpenLines : roomCloseLines));
        }

        public void Sleep()
        {
            SetState(PetState.Sleep, 0f);
            lastInteract = -9999f;
        }

        public void WakeUp()
        {
            Interacted();
            SetState(PetState.Surprised, 0.9f);
            Say(Pick(wakeLines));
        }

        public void ResetToCorner()
        {
            var a = Area();
            transform.position = new Vector3(a.max, a.ground + 3f, 0f);
            airborne = true;
            vy = 0f;
        }

        public Bounds VisualBounds => sr.bounds;

        public void Say(string line, float seconds = 0f)
        {
            if (bubble != null && !string.IsNullOrEmpty(line)) bubble.Show(line, seconds);
        }

        static string Pick(string[] lines)
        {
            if (lines == null || lines.Length == 0) return null;
            return lines[Random.Range(0, lines.Length)];
        }

        void SpawnHeart()
        {
            if (heartSprite == null) return;
            var go = new GameObject("愛心");
            var hsr = go.AddComponent<SpriteRenderer>();
            hsr.sprite = heartSprite;
            hsr.sortingOrder = 600;
            var b = sr.bounds;
            go.transform.position = new Vector3(b.center.x + Random.Range(-0.6f, 0.6f), b.max.y - 0.2f, 0f);
            go.AddComponent<FloatUpFx>();
        }

        void SavePosition(float x)
        {
            if (room != null && room.IsOpen) return; // 房間裡的位置跟著房間，不另外存
            MomoSave.Data.hasPet = true;
            MomoSave.Data.petX = x;
            MomoSave.Save();
        }
    }
}

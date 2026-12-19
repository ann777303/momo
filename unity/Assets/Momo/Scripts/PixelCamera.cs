using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 讓像素圖保持整數倍放大：scale = 3 代表圖上 1 格 = 螢幕上 3 個像素。
    /// 想讓默默變大變小，改 scale 就好（右鍵選單也能改）。
    /// </summary>
    [ExecuteAlways]
    [RequireComponent(typeof(Camera))]
    public class PixelCamera : MonoBehaviour
    {
        static PixelCamera instance;
        public static PixelCamera Instance
        {
            get
            {
                if (instance == null && Camera.main != null) instance = Camera.main.GetComponent<PixelCamera>();
                return instance;
            }
            private set { instance = value; }
        }

        [Tooltip("素材的 Pixels Per Unit，要跟圖片匯入設定一樣")]
        public int pixelsPerUnit = 16;

        [Range(1, 8)]
        [Tooltip("放大倍率")]
        public int scale = 3;

        Camera cam;

        public Camera Cam { get { if (cam == null) cam = GetComponent<Camera>(); return cam; } }

        void OnEnable()
        {
            Instance = this;
            if (Application.isPlaying) scale = Mathf.Clamp(MomoSave.Data.scale, 1, 8);
        }

        void LateUpdate() { Apply(); }

        public void Apply()
        {
            Cam.orthographic = true;
            Cam.orthographicSize = Mathf.Max(1, Screen.height) / (2f * pixelsPerUnit * scale);
        }

        public void SetScale(int s)
        {
            scale = Mathf.Clamp(s, 1, 8);
            MomoSave.Data.scale = scale;
            MomoSave.Save();
            Apply();
        }

        /// <summary>畫面範圍（世界座標）。</summary>
        public Rect WorldRect
        {
            get
            {
                Apply();
                float h = Cam.orthographicSize * 2f;
                float w = h * Cam.aspect;
                Vector3 c = transform.position;
                return new Rect(c.x - w / 2f, c.y - h / 2f, w, h);
            }
        }
    }
}

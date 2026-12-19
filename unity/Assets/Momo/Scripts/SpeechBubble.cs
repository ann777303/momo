using UnityEngine;
using UnityEngine.UI;

namespace Momo
{
    /// <summary>
    /// 頭上的對話泡泡：一個字一個字打出來，過幾秒自己收起來。
    /// 泡泡的圖、字的大小顏色，都可以直接在 Bubble 和 Text 物件上改。
    /// </summary>
    public class SpeechBubble : MonoBehaviour
    {
        public PetController pet;
        public RectTransform box;
        public Text text;
        public Image image;

        [Tooltip("放自己的字型（.ttf）；空著就用 Windows 的微軟正黑體")]
        public Font customFont;
        [Tooltip("每秒打幾個字")]
        public float charsPerSecond = 24f;
        [Tooltip("泡泡跟頭頂的距離（螢幕像素）")]
        public float gapAbove = 6f;

        string full = "";
        float shownChars;
        float hideAt;

        void Start()
        {
            if (text != null) text.font = customFont != null ? customFont : MomoFont.Get();
            if (box != null) box.gameObject.SetActive(false);
        }

        public void Show(string line, float seconds = 0f)
        {
            full = line;
            shownChars = 0f;
            if (seconds <= 0f) seconds = Mathf.Clamp(1.8f + line.Length * 0.18f, 2.5f, 8f);
            hideAt = Time.time + line.Length / charsPerSecond + seconds;
            if (text != null) text.text = "";
            if (box != null) box.gameObject.SetActive(true);
        }

        public void Hide()
        {
            if (box != null) box.gameObject.SetActive(false);
        }

        void LateUpdate()
        {
            if (image != null && PixelCamera.Instance != null)
                image.pixelsPerUnitMultiplier = 1f / PixelCamera.Instance.scale;

            if (box == null || !box.gameObject.activeSelf || pet == null) return;

            if (shownChars < full.Length)
            {
                shownChars = Mathf.Min(full.Length, shownChars + charsPerSecond * Time.deltaTime);
                text.text = full.Substring(0, Mathf.CeilToInt(shownChars));
            }
            if (Time.time >= hideAt) { Hide(); return; }

            var cam = PixelCamera.Instance != null ? PixelCamera.Instance.Cam : Camera.main;
            if (cam == null) return;
            var b = pet.VisualBounds;
            Vector3 head = cam.WorldToScreenPoint(new Vector3(b.center.x, b.max.y, 0f));
            float halfW = box.rect.width * 0.5f;
            float x = Mathf.Clamp(head.x, halfW + 4f, Screen.width - halfW - 4f);
            float y = Mathf.Min(head.y + gapAbove, Screen.height - box.rect.height - 4f);
            box.position = new Vector3(Mathf.Round(x), Mathf.Round(y), 0f);
        }
    }
}

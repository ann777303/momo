using UnityEngine;

namespace Momo
{
    /// <summary>往上飄、慢慢變透明，然後消失（摸頭時的愛心）。</summary>
    public class FloatUpFx : MonoBehaviour
    {
        public float speed = 1.2f;
        public float life = 1.1f;
        float t;
        SpriteRenderer sr;
        float sway;

        void Start()
        {
            sr = GetComponent<SpriteRenderer>();
            sway = Random.Range(0f, 6f);
        }

        void Update()
        {
            t += Time.deltaTime;
            transform.position += new Vector3(Mathf.Sin((t + sway) * 6f) * 0.3f * Time.deltaTime, speed * Time.deltaTime, 0f);
            if (sr != null)
            {
                var c = sr.color;
                c.a = Mathf.Clamp01(1f - t / life);
                sr.color = c;
            }
            if (t >= life) Destroy(gameObject);
        }
    }
}

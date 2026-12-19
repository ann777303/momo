using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 房間裡的一件家具。佈置模式下可以拖曳，位置會記住。
    /// 新增家具：把圖拖進房間底下，加上 SpriteRenderer、BoxCollider2D 和這個元件，取一個不重複的 id。
    /// </summary>
    [RequireComponent(typeof(SpriteRenderer))]
    public class RoomItem : MonoBehaviour
    {
        [Tooltip("存檔用的名字，每件家具都要不一樣")]
        public string id;
        [Tooltip("勾起來：永遠在其他東西後面（地毯、掛在牆上的東西）")]
        public bool alwaysBehind;

        SpriteRenderer sr;
        Vector3 defaultLocal;

        /// <summary>越下面（離鏡頭越近）排越前面。</summary>
        public static int OrderForY(float worldY) => Mathf.RoundToInt(-worldY * 16f);

        void Awake()
        {
            sr = GetComponent<SpriteRenderer>();
            defaultLocal = transform.localPosition;
            if (string.IsNullOrEmpty(id)) id = name;
        }

        void Start()
        {
            var saved = MomoSave.FindItem(id);
            if (saved != null) transform.localPosition = new Vector3(saved.x, saved.y, 0f);
        }

        void LateUpdate()
        {
            sr.sortingOrder = alwaysBehind ? -900 : OrderForY(transform.position.y);
        }

        public void SavePosition()
        {
            MomoSave.SetItem(id, transform.localPosition);
            MomoSave.Save();
        }

        public void ResetPosition()
        {
            transform.localPosition = defaultLocal;
        }
    }
}

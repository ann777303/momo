using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 默默的房間：可以打開、收起、整個拖著走。
    /// FloorLeft／FloorRight 兩個點決定默默能走的地板（高度用 FloorLeft 的 y）。
    /// </summary>
    public class RoomController : MonoBehaviour
    {
        public SpriteRenderer background;
        public Transform floorLeft;
        public Transform floorRight;
        public PetController pet;

        public bool IsOpen => gameObject.activeSelf;

        bool placed;

        public (float min, float max, float ground) FloorArea()
        {
            return (floorLeft.position.x, floorRight.position.x, floorLeft.position.y);
        }

        public Bounds Bounds => background.bounds;

        void OnEnable()
        {
            if (!placed) PlaceFromSave();
        }

        void PlaceFromSave()
        {
            placed = true;
            var d = MomoSave.Data;
            if (d.hasRoom) transform.position = new Vector3(d.roomX, d.roomY, 0f);
            else PlaceDefault();
            ClampToScreen();
        }

        /// <summary>預設放在右下角、工作列上面。</summary>
        public void PlaceDefault()
        {
            if (PixelCamera.Instance == null) return;
            var r = PixelCamera.Instance.WorldRect;
            var e = background.bounds.extents;
            transform.position = new Vector3(r.xMax - e.x - 1f, r.yMin + e.y + 0.5f, 0f);
        }

        public void SetOpen(bool open)
        {
            if (open == IsOpen) return;
            gameObject.SetActive(open);
            MomoSave.Data.roomOpen = open;
            MomoSave.Save();
            if (pet != null) pet.OnRoomToggled(open);
        }

        public void MoveTo(Vector3 world)
        {
            world.z = 0f;
            transform.position = world;
            ClampToScreen();
        }

        public void ClampToScreen()
        {
            if (PixelCamera.Instance == null || background == null) return;
            var r = PixelCamera.Instance.WorldRect;
            var b = background.bounds;
            Vector3 p = transform.position;
            Vector3 off = b.center - p;
            p.x = Mathf.Clamp(p.x, r.xMin + b.extents.x - off.x, Mathf.Max(r.xMin + b.extents.x - off.x, r.xMax - b.extents.x - off.x));
            p.y = Mathf.Clamp(p.y, r.yMin + b.extents.y - off.y, Mathf.Max(r.yMin + b.extents.y - off.y, r.yMax - b.extents.y - off.y));
            transform.position = p;
        }

        public void SavePosition()
        {
            MomoSave.Data.hasRoom = true;
            MomoSave.Data.roomX = transform.position.x;
            MomoSave.Data.roomY = transform.position.y;
            MomoSave.Save();
        }

        public void ResetLayout()
        {
            foreach (var it in GetComponentsInChildren<RoomItem>(true)) it.ResetPosition();
            PlaceDefault();
            ClampToScreen();
        }
    }
}

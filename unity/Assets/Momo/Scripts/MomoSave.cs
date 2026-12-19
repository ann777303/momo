using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace Momo
{
    [Serializable]
    public class ItemPos
    {
        public string id;
        public float x, y;
    }

    [Serializable]
    public class MomoSaveData
    {
        public bool hasPet;
        public float petX;
        public bool roomOpen;
        public bool hasRoom;
        public float roomX, roomY;
        public int scale = 3;
        public bool greeted;
        public string helperExe = "";
        public List<ItemPos> items = new List<ItemPos>();
    }

    /// <summary>
    /// 把位置、房間佈置存在電腦裡（%USERPROFILE%\AppData\LocalLow\公司名\默默\momo-save.json）。
    /// </summary>
    public static class MomoSave
    {
        static MomoSaveData data;

        static string FilePath => Path.Combine(Application.persistentDataPath, "momo-save.json");

        public static MomoSaveData Data
        {
            get
            {
                if (data == null) Load();
                return data;
            }
        }

        public static void Load()
        {
            try
            {
                data = File.Exists(FilePath)
                    ? JsonUtility.FromJson<MomoSaveData>(File.ReadAllText(FilePath))
                    : new MomoSaveData();
            }
            catch (Exception e)
            {
                Debug.LogWarning("讀取存檔失敗，改用新的：" + e.Message);
                data = new MomoSaveData();
            }
            if (data == null) data = new MomoSaveData();
            if (data.items == null) data.items = new List<ItemPos>();
        }

        public static void Save()
        {
            if (data == null) return;
            try { File.WriteAllText(FilePath, JsonUtility.ToJson(data, true)); }
            catch (Exception e) { Debug.LogWarning("存檔失敗：" + e.Message); }
        }

        public static ItemPos FindItem(string id)
        {
            foreach (var it in Data.items) if (it.id == id) return it;
            return null;
        }

        public static void SetItem(string id, Vector2 local)
        {
            var it = FindItem(id);
            if (it == null) { it = new ItemPos { id = id }; Data.items.Add(it); }
            it.x = local.x;
            it.y = local.y;
        }

        /// <summary>清掉存檔（右鍵選單「重設位置」會用到）。</summary>
        public static void Reset()
        {
            int keepScale = Data.scale;
            data = new MomoSaveData { scale = keepScale, greeted = true };
            Save();
        }
    }
}

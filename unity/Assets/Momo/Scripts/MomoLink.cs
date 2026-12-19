using System;
using System.Collections;
using System.Diagnostics;
using System.IO;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;
using Debug = UnityEngine.Debug;

#pragma warning disable 0649, 0414
namespace Momo
{
    /// <summary>
    /// 跟電腦版默默（Electron 外殼）連線。外殼在背景開著你登入好的默默網頁，
    /// AI 聊天交給它處理，所以用的是你的 Claude 訂閱，不另外花 API 費用。
    ///
    /// 外殼沒開的話，會自動幫你在背景打開（找不到就請你自己打開一次）。
    /// </summary>
    public class MomoLink : MonoBehaviour
    {
        public static MomoLink Instance { get; private set; }

        [Tooltip("沒連上時自動在背景打開電腦版默默")]
        public bool launchHelper = true;
        [Tooltip("電腦版默默的 MoMo.exe 位置；空著會自動找")]
        public string helperExe = "";
        [Tooltip("多久檢查一次連線（秒）")]
        public float statusEvery = 5f;

        /// <summary>有連上電腦版默默。</summary>
        public bool Connected { get; private set; }
        /// <summary>網頁已登入、可以聊天。</summary>
        public bool Ready { get; private set; }
        public bool Online { get; private set; }
        public string CharacterName { get; private set; } = "";
        public bool Talking { get; private set; }

        [Serializable] class Info { public int port; public string token; public string exe; }
        [Serializable] class TalkReq { public string text; }
        [Serializable] class TalkRes { public bool ok; public string reply; public string err; }
        [Serializable] class StatusRes { public bool ok; public bool online; public bool ready; public bool hasTalk; public string name; public int unityUpdate; }

        Info info;
        bool launched;
        int notifiedUpdate;
        bool autoLaunched;
        float launchedAt;

        static string AppData => Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        static readonly string[] Folders = { "默默", "pet-room" };

        void Awake() { Instance = this; }

        IEnumerator Start()
        {
            while (true)
            {
                yield return CheckStatus();
                yield return new WaitForSecondsRealtime(statusEvery);
            }
        }

        bool LoadInfo()
        {
            foreach (var f in Folders)
            {
                var p = Path.Combine(AppData, f, "unity-bridge.json");
                try
                {
                    if (!File.Exists(p)) continue;
                    info = JsonUtility.FromJson<Info>(File.ReadAllText(p));
                    if (info != null && info.port > 0 && !string.IsNullOrEmpty(info.token))
                    {
                        if (!string.IsNullOrEmpty(info.exe)) { MomoSave.Data.helperExe = info.exe; }
                        return true;
                    }
                }
                catch { }
            }
            info = null;
            return false;
        }

        UnityWebRequest Make(string method, string path, string json = null)
        {
            var req = new UnityWebRequest($"http://127.0.0.1:{info.port}{path}", method);
            req.downloadHandler = new DownloadHandlerBuffer();
            if (json != null)
            {
                req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
                req.SetRequestHeader("Content-Type", "application/json; charset=utf-8");
            }
            req.SetRequestHeader("X-Momo-Token", info.token);
            return req;
        }

        IEnumerator CheckStatus()
        {
            if (!LoadInfo())
            {
                SetDisconnected();
                TryLaunch(true);
                yield break;
            }
            using (var req = Make("GET", "/status"))
            {
                req.timeout = 8;
                yield return req.SendWebRequest();
                if (req.result != UnityWebRequest.Result.Success)
                {
                    SetDisconnected();
                    TryLaunch(true);
                    yield break;
                }
                var s = JsonUtility.FromJson<StatusRes>(req.downloadHandler.text);
                bool wasConnected = Connected;
                Connected = s != null && s.ok;
                Online = s != null && s.online;
                Ready = s != null && s.ready && s.hasTalk;
                if (s != null && !string.IsNullOrEmpty(s.name)) CharacterName = s.name;
                if (!wasConnected && Connected) Debug.Log("默默：已連上電腦版默默");
                // 電腦版已經下載好新版 Unity 默默：提醒一次，關掉再打開就會換成新版
                if (s != null && s.unityUpdate > 0 && s.unityUpdate != notifiedUpdate)
                {
                    notifiedUpdate = s.unityUpdate;
                    if (PetController.Instance != null) PetController.Instance.Say("我有新版本了！下次關掉再打開我，就會自動換成新的。", 8f);
                }
            }
        }

        void SetDisconnected()
        {
            Connected = false;
            Ready = false;
        }

        /// <summary>找到電腦版默默並打開。hidden = true 時只在背景開，不跳出主視窗。</summary>
        public bool TryLaunch(bool hidden)
        {
            if (hidden && (!launchHelper || autoLaunched)) return false; // 自動開只試一次
            if (launched && Time.realtimeSinceStartup - launchedAt < 20f) return true; // 剛開過，等它啟動
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            string exe = FindHelperExe();
            if (exe == null) return false;
            try
            {
                Process.Start(new ProcessStartInfo(exe, hidden ? "--hidden --unity" : "--unity") { UseShellExecute = false });
                launched = true;
                if (hidden) autoLaunched = true;
                launchedAt = Time.realtimeSinceStartup;
                return true;
            }
            catch (Exception e)
            {
                Debug.LogWarning("默默：打不開電腦版默默：" + e.Message);
            }
#endif
            return false;
        }

        string FindHelperExe()
        {
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates =
            {
                helperExe,
                MomoSave.Data.helperExe,
                Path.Combine(local, "Programs", "默默", "MoMo.exe"),
                Path.Combine(local, "Programs", "pet-room", "MoMo.exe"),
            };
            foreach (var c in candidates)
                if (!string.IsNullOrEmpty(c) && File.Exists(c) && c.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return c;
            return null;
        }

        /// <summary>打開電腦版默默的主視窗（第一次要在這裡登入 Claude）。</summary>
        public void ShowLogin(Action<string> onFail = null)
        {
            StartCoroutine(ShowLoginCo(onFail));
        }

        IEnumerator ShowLoginCo(Action<string> onFail)
        {
            if (Connected && info != null)
            {
                using (var req = Make("POST", "/show", "{}"))
                {
                    req.timeout = 8;
                    yield return req.SendWebRequest();
                    if (req.result == UnityWebRequest.Result.Success) yield break;
                }
            }
            launched = false;
            if (!TryLaunch(false))
                onFail?.Invoke("找不到電腦版默默。請先安裝並打開一次電腦版默默（MoMo.exe），之後我就會自動找到它。");
        }

        /// <summary>把一句話交給背景的默默網頁，回覆出來後呼叫 onReply。</summary>
        public void Talk(string text, Action<string, bool> onReply)
        {
            StartCoroutine(TalkCo(text, onReply));
        }

        IEnumerator TalkCo(string text, Action<string, bool> onReply)
        {
            if (!Connected || info == null)
            {
                yield return CheckStatus();
                if (!Connected)
                {
                    onReply?.Invoke("我連不上電腦版默默…右鍵選單按「登入 Claude」幫我打開它好嗎？", false);
                    yield break;
                }
            }
            Talking = true;
            string json = JsonUtility.ToJson(new TalkReq { text = text });
            using (var req = Make("POST", "/talk", json))
            {
                req.timeout = 330;
                yield return req.SendWebRequest();
                Talking = false;
                if (req.result != UnityWebRequest.Result.Success)
                {
                    SetDisconnected();
                    onReply?.Invoke("連線斷掉了…等一下再試一次好嗎？", false);
                    yield break;
                }
                TalkRes r = null;
                try { r = JsonUtility.FromJson<TalkRes>(req.downloadHandler.text); } catch { }
                if (r == null) { onReply?.Invoke("我沒聽清楚回覆…再說一次？", false); yield break; }
                bool ok = r.ok && string.IsNullOrEmpty(r.err);
                string reply = string.IsNullOrEmpty(r.reply) ? "（……）" : r.reply;
                onReply?.Invoke(reply, ok);
            }
        }
    }
}

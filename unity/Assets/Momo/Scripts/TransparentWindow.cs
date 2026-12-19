using System;
using System.Collections;
using UnityEngine;

#pragma warning disable 0649, 0169
namespace Momo
{
    /// <summary>
    /// 把打包出來的視窗變成：透明、沒有邊框、蓋滿桌面（工作列以上）、永遠在最上層，
    /// 而且沒有東西的地方滑鼠會點穿到後面的視窗。
    /// 在 Unity 編輯器裡不會有作用，只看得到灰色背景。
    /// </summary>
    public class TransparentWindow : MonoBehaviour
    {
        public static IntPtr Hwnd { get; private set; }

        [Tooltip("勾起來：工作列不會出現默默的圖示（要從右鍵選單結束）")]
        public bool hideFromTaskbar = false;

        [Tooltip("每隔幾秒重新把視窗拉到最上層")]
        public float keepOnTopInterval = 3f;

        bool clickThrough;
        bool ready;
        float nextTopmost;

        void Awake()
        {
            Application.runInBackground = true;
            Application.targetFrameRate = 60;
        }

        IEnumerator Start()
        {
#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
            var cam = Camera.main;
            if (cam != null)
            {
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = new Color(0f, 0f, 0f, 0f);
            }

            var wa = Win32.GetWorkArea();
            int w = wa.Right - wa.Left, h = wa.Bottom - wa.Top;
            Screen.SetResolution(w, h, FullScreenMode.Windowed);
            yield return null;
            yield return null;

            Hwnd = Win32.FindOwnWindow();
            if (Hwnd == IntPtr.Zero)
            {
                Debug.LogWarning("找不到默默的視窗，透明效果沒有套用。");
                yield break;
            }

            var margins = new Win32.MARGINS { Left = -1 };
            Win32.DwmExtendFrameIntoClientArea(Hwnd, ref margins);
            Win32.SetWindowLong(Hwnd, Win32.GWL_STYLE, Win32.WS_POPUP | Win32.WS_VISIBLE);
            clickThrough = true;
            ApplyExStyle();
            Win32.SetWindowPos(Hwnd, Win32.HWND_TOPMOST, wa.Left, wa.Top, w, h,
                Win32.SWP_FRAMECHANGED | Win32.SWP_SHOWWINDOW);
            ready = true;
#else
            yield break;
#endif
        }

        /// <summary>true：滑鼠點穿到後面的視窗；false：默默接收滑鼠。</summary>
        public void SetClickThrough(bool on)
        {
            if (!ready || on == clickThrough) return;
            clickThrough = on;
            ApplyExStyle();
        }

        void ApplyExStyle()
        {
#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
            int ex = Win32.WS_EX_LAYERED;
            if (clickThrough) ex |= Win32.WS_EX_TRANSPARENT;
            if (hideFromTaskbar) ex |= Win32.WS_EX_TOOLWINDOW;
            Win32.SetWindowLong(Hwnd, Win32.GWL_EXSTYLE, ex);
#endif
        }

        void Update()
        {
#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
            if (ready && Time.unscaledTime >= nextTopmost)
            {
                nextTopmost = Time.unscaledTime + keepOnTopInterval;
                Win32.SetWindowPos(Hwnd, Win32.HWND_TOPMOST, 0, 0, 0, 0,
                    Win32.SWP_NOMOVE | Win32.SWP_NOSIZE | Win32.SWP_NOACTIVATE);
            }
#endif
        }
    }
}

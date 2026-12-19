using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace Momo
{
    /// <summary>
    /// 統一讀滑鼠。打包版用 Windows 直接讀（視窗點穿時 Unity 收不到滑鼠），
    /// 編輯器裡用 Unity 的輸入系統（新舊兩種都支援）。
    /// </summary>
    public static class InputBridge
    {
        static int polledFrame = -1;
        static bool left, leftPrev, right, rightPrev;

        static void Poll()
        {
            if (polledFrame == Time.frameCount) return;
            polledFrame = Time.frameCount;
            leftPrev = left;
            rightPrev = right;
#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
            left = (Win32.GetAsyncKeyState(0x01) & 0x8000) != 0;
            right = (Win32.GetAsyncKeyState(0x02) & 0x8000) != 0;
#elif ENABLE_INPUT_SYSTEM
            var m = Mouse.current;
            left = m != null && m.leftButton.isPressed;
            right = m != null && m.rightButton.isPressed;
#else
            left = Input.GetMouseButton(0);
            right = Input.GetMouseButton(1);
#endif
        }

        public static bool LeftDown { get { Poll(); return left && !leftPrev; } }
        public static bool LeftHeld { get { Poll(); return left; } }
        public static bool LeftUp { get { Poll(); return !left && leftPrev; } }
        public static bool RightDown { get { Poll(); return right && !rightPrev; } }

        /// <summary>滑鼠在 Unity 畫面上的位置（左下角是 0,0）。</summary>
        public static Vector2 MousePosition
        {
            get
            {
#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
                if (TransparentWindow.Hwnd != System.IntPtr.Zero && Win32.GetCursorPos(out var p))
                {
                    Win32.ScreenToClient(TransparentWindow.Hwnd, ref p);
                    return new Vector2(p.X, Screen.height - 1 - p.Y);
                }
#endif
#if ENABLE_INPUT_SYSTEM
                var m = Mouse.current;
                return m != null ? m.position.ReadValue() : Vector2.zero;
#else
                return Input.mousePosition;
#endif
            }
        }

        /// <summary>滾輪，往上滾是正的，一格約 1。</summary>
        public static float Scroll
        {
            get
            {
#if ENABLE_INPUT_SYSTEM
                var m = Mouse.current;
                return m != null ? m.scroll.ReadValue().y / 120f : 0f;
#else
                return Input.mouseScrollDelta.y;
#endif
            }
        }
    }
}

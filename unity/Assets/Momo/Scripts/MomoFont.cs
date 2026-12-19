using UnityEngine;

namespace Momo
{
    /// <summary>
    /// 中文字型：直接用 Windows 內建的微軟正黑體，不用另外放字型檔。
    /// 想換成自己的字型，在 SpeechBubble 的 Custom Font 欄位放進 .ttf 就好。
    /// </summary>
    public static class MomoFont
    {
        static Font font;

        public static readonly string[] Candidates =
        {
            "Microsoft JhengHei UI", "Microsoft JhengHei", "PMingLiU", "PingFang TC", "Noto Sans CJK TC", "Arial"
        };

        public static Font Get()
        {
            if (font == null) font = Font.CreateDynamicFontFromOSFont(Candidates, 22);
            return font;
        }
    }
}

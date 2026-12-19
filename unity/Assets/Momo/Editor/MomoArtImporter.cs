using UnityEditor;
using UnityEngine;

namespace Momo.EditorTools
{
    /// <summary>
    /// 放進 Assets/Momo/Art 的新圖片，自動設成像素圖：不模糊、不壓縮、16 Pixels Per Unit。
    /// 只在圖片第一次匯入時套用，之後你自己改的設定不會被蓋掉。
    /// </summary>
    public class MomoArtImporter : AssetPostprocessor
    {
        void OnPreprocessTexture()
        {
            if (!assetPath.Replace('\\', '/').Contains("/Momo/Art/")) return;
            if (!assetImporter.importSettingsMissing) return;
            MomoSetup.ApplyPixelSettings((TextureImporter)assetImporter, assetPath);
        }
    }
}

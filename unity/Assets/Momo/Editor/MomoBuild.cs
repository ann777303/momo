using System;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Momo.EditorTools
{
    /// <summary>
    /// 打包 Windows 版。GitHub 自動打包會呼叫 BuildFromCI；
    /// 你也可以按上方選單「默默 → 打包 Windows 版」在自己電腦上打包。
    /// </summary>
    public static class MomoBuild
    {
        const string ExeName = "MomoUnity.exe";

        [MenuItem("默默/打包 Windows 版", false, 10)]
        public static void BuildFromMenu()
        {
            string folder = EditorUtility.SaveFolderPanel("要把默默打包到哪個資料夾？（選一個空資料夾）", "", "MomoUnity");
            if (string.IsNullOrEmpty(folder)) return;
            var result = Build(System.IO.Path.Combine(folder, ExeName));
            if (result == BuildResult.Succeeded) EditorUtility.RevealInFinder(folder);
            else EditorUtility.DisplayDialog("默默", "打包失敗，詳細原因請看 Console 視窗。", "好");
        }

        /// <summary>GitHub Actions（GameCI）用的打包入口。</summary>
        public static void BuildFromCI()
        {
            string path = Arg("-customBuildPath");
            if (string.IsNullOrEmpty(path)) path = "Build/StandaloneWindows64/" + ExeName;
            if (System.IO.Directory.Exists(path) || path.EndsWith("/") || path.EndsWith("\\")) path = System.IO.Path.Combine(path, ExeName);
            var result = Build(path);
            if (result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }

        static BuildResult Build(string path)
        {
            MomoSetup.PrepareForBuild();
            var options = new BuildPlayerOptions
            {
                scenes = new[] { MomoSetup.ScenePath },
                locationPathName = path,
                target = BuildTarget.StandaloneWindows64,
                targetGroup = BuildTargetGroup.Standalone,
                options = BuildOptions.None,
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            Debug.Log("默默：打包結果 " + report.summary.result + "，大小 " + report.summary.totalSize / (1024 * 1024) + " MB，位置 " + path);
            return report.summary.result;
        }

        static string Arg(string name)
        {
            var args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }
    }
}

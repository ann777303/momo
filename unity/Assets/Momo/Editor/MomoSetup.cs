using System.IO;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.UI;

namespace Momo.EditorTools
{
    /// <summary>
    /// 上方選單「默默」：一鍵建好試作場景、動畫和打包設定。
    /// </summary>
    public static class MomoSetup
    {
        const string Root = "Assets/Momo";
        const string Art = Root + "/Art";
        const string AnimDir = Root + "/Animations";
        public const string ScenePath = Root + "/Momo.unity";
        const string ControllerPath = AnimDir + "/Pet.controller";
        public const int PPU = 16;

        // 動畫名稱要跟 PetState 的順序一樣：0 Idle、1 Walk、2 Drag、3 Surprised、4 Happy、5 Sleep
        static readonly (string name, string[] frames, float fps, bool loop)[] Clips =
        {
            ("Idle", new[] { "idle_0", "idle_0", "idle_1", "idle_1", "idle_0", "idle_0", "idle_1", "idle_1", "blink" }, 4f, true),
            ("Walk", new[] { "walk_0", "walk_1" }, 6f, true),
            ("Drag", new[] { "drag_0", "drag_1" }, 8f, true),
            ("Surprised", new[] { "surprised" }, 4f, false),
            ("Happy", new[] { "happy_0", "happy_1" }, 5f, true),
            ("Sleep", new[] { "sleep_0", "sleep_1" }, 1.5f, true),
        };

        // 家具：存檔 id、物件名稱、圖、房間裡的位置（單位）、是否永遠在後面
        static readonly (string id, string label, string sprite, float x, float y, bool behind)[] Furniture =
        {
            ("rug", "地毯", "rug", 0.6f, -3.2f, true),
            ("poster", "海報", "poster", 3.1f, 0.9f, true),
            ("shelf", "書架", "shelf", -3.7f, -1.4f, false),
            ("bed", "床", "bed", -1.4f, -1.9f, false),
            ("plant", "盆栽", "plant", 0.6f, -1.5f, false),
            ("desk", "書桌", "desk", 2.4f, -1.5f, false),
            ("lamp", "立燈", "lamp", 3.9f, -1.3f, false),
        };

        // ---------------- 選單 ----------------

        [MenuItem("默默/建立試作場景", false, 1)]
        public static void BuildAll()
        {
            if (File.Exists(ScenePath) &&
                !EditorUtility.DisplayDialog("默默", "已經有 Momo 場景了。重建會蓋掉你在場景裡改過的東西（圖片和動畫不會動）。要繼續嗎？", "重建", "取消"))
                return;
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;

            FixArt();
            ConfigurePlayer();
            var ctrl = EnsureAnimations(false);
            BuildScene(ctrl);
            FinishDialog("完成！");
        }

        static bool needRestart;

        static T Find<T>() where T : Object
        {
#if UNITY_2023_1_OR_NEWER
            return Object.FindFirstObjectByType<T>(FindObjectsInactive.Include);
#else
            return Object.FindObjectOfType<T>(true);
#endif
        }

        static void FinishDialog(string head)
        {
            EditorUtility.DisplayDialog("默默",
                head + "\n\n" +
                "1. 按上面的 ▶ 就能試玩（編輯器裡背景是灰色的）。\n" +
                "2. 透明桌寵要打包才看得到：File → Build Profiles（舊版叫 Build Settings）→ Windows → Build。\n" +
                "3. 聊天要先打開電腦版默默並登入 Claude。\n" +
                "4. 換圖、改動畫、改台詞的方法寫在 Momo 資料夾的「說明.md」。" +
                (needRestart ? "\n\n⚠ 為了讓中文輸入法能用，已把輸入設定改成「Both」，請關掉 Unity 再打開一次才會生效。" : ""), "好");
        }

        [MenuItem("默默/把聊天功能加進目前的場景", false, 2)]
        public static void AddChatToOpenScene()
        {
            var pet = Find<PetController>();
            var desk = Find<DesktopInteraction>();
            if (pet == null || desk == null)
            {
                EditorUtility.DisplayDialog("默默", "目前的場景裡找不到默默。請先打開 Momo 場景，或按「建立試作場景」。", "好");
                return;
            }
            if (Find<ChatPanel>() != null)
            {
                EditorUtility.DisplayDialog("默默", "這個場景已經有聊天視窗了。", "好");
                return;
            }
            ConfigurePlayer();
            BuildChat(pet, desk.gameObject);
            EditorSceneManager.MarkSceneDirty(pet.gameObject.scene);
            EditorSceneManager.SaveScene(pet.gameObject.scene);
            FinishDialog("聊天功能加好了。");
        }

        /// <summary>給自動打包用：補齊設定、動畫和場景，不跳任何視窗。已經有場景就用你的場景。</summary>
        public static void PrepareForBuild()
        {
            FixArt();
            ConfigurePlayer();
            var ctrl = EnsureAnimations(false);
            if (!File.Exists(ScenePath)) BuildScene(ctrl);
            else EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            AssetDatabase.SaveAssets();
        }

        [MenuItem("默默/重建動畫（會蓋掉你改過的動畫）", false, 20)]
        public static void RebuildAnimations()
        {
            if (!EditorUtility.DisplayDialog("默默", "會用 Art/Pet 裡的圖重新產生所有動畫，你在 Animator 和動畫檔裡改過的會不見。要繼續嗎？", "重建", "取消"))
                return;
            FixArt();
            EnsureAnimations(true);
            Debug.Log("默默：動畫已重建。場景裡的角色會自動用新的 Animator。");
        }

        [MenuItem("默默/只套用打包設定", false, 21)]
        public static void OnlyPlayerSettings()
        {
            ConfigurePlayer();
            EditorUtility.DisplayDialog("默默", "已套用：關閉 DXGI Flip Model、使用 DirectX 11、背景執行、視窗模式、關閉 HDR。", "好");
        }

        [MenuItem("默默/打開存檔資料夾", false, 40)]
        public static void OpenSaveFolder()
        {
            EditorUtility.RevealInFinder(Application.persistentDataPath);
        }

        [MenuItem("默默/刪除編輯器裡的存檔", false, 41)]
        public static void DeleteSave()
        {
            var p = Path.Combine(Application.persistentDataPath, "momo-save.json");
            if (File.Exists(p)) File.Delete(p);
            Debug.Log("默默：已刪除 " + p);
        }

        // ---------------- 圖片 ----------------

        public static void ApplyPixelSettings(TextureImporter ti, string path)
        {
            string p = path.Replace('\\', '/');
            ti.textureType = TextureImporterType.Sprite;
            ti.spriteImportMode = SpriteImportMode.Single;
            ti.spritePixelsPerUnit = PPU;
            ti.filterMode = FilterMode.Point;
            ti.textureCompression = TextureImporterCompression.Uncompressed;
            ti.mipmapEnabled = false;
            ti.alphaIsTransparency = true;
            ti.wrapMode = TextureWrapMode.Clamp;

            var s = new TextureImporterSettings();
            ti.ReadTextureSettings(s);
            bool feet = p.Contains("/Art/Pet/") || p.Contains("/Art/Furniture/");
            s.spriteAlignment = (int)(feet ? SpriteAlignment.BottomCenter : SpriteAlignment.Center);
            s.spriteMeshType = SpriteMeshType.FullRect;
            if (p.EndsWith("/UI/bubble.png")) s.spriteBorder = new Vector4(4, 4, 4, 4);
            ti.SetTextureSettings(s);
        }

        static void FixArt()
        {
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { Art }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                var ti = AssetImporter.GetAtPath(path) as TextureImporter;
                if (ti == null) continue;
                if (ti.textureType == TextureImporterType.Sprite && ti.filterMode == FilterMode.Point &&
                    Mathf.Approximately(ti.spritePixelsPerUnit, PPU)) continue; // 已經設定過就不動
                ApplyPixelSettings(ti, path);
                ti.SaveAndReimport();
            }
            AssetDatabase.Refresh();
        }

        static Sprite S(string rel)
        {
            var sp = AssetDatabase.LoadAssetAtPath<Sprite>(Art + "/" + rel + ".png");
            if (sp == null) Debug.LogWarning("默默：找不到圖片 " + Art + "/" + rel + ".png");
            return sp;
        }

        // ---------------- 動畫 ----------------

        static AnimatorController EnsureAnimations(bool overwrite)
        {
            if (!AssetDatabase.IsValidFolder(AnimDir)) AssetDatabase.CreateFolder(Root, "Animations");

            var existing = AssetDatabase.LoadAssetAtPath<AnimatorController>(ControllerPath);
            if (existing != null && !overwrite) return existing;
            if (existing != null) AssetDatabase.DeleteAsset(ControllerPath);

            var ctrl = AnimatorController.CreateAnimatorControllerAtPath(ControllerPath);
            ctrl.AddParameter("State", AnimatorControllerParameterType.Int);
            var sm = ctrl.layers[0].stateMachine;

            for (int i = 0; i < Clips.Length; i++)
            {
                var c = Clips[i];
                var clip = MakeClip(c.name, c.frames, c.fps, c.loop);
                var state = sm.AddState(c.name, new Vector3(320f, i * 70f, 0f));
                state.motion = clip;
                if (i == 0) sm.defaultState = state;

                var t = sm.AddAnyStateTransition(state);
                t.AddCondition(AnimatorConditionMode.Equals, i, "State");
                t.hasExitTime = false;
                t.duration = 0f;
                t.canTransitionToSelf = false;
            }
            AssetDatabase.SaveAssets();
            return ctrl;
        }

        static AnimationClip MakeClip(string name, string[] frames, float fps, bool loop)
        {
            string path = AnimDir + "/Pet_" + name + ".anim";
            if (AssetDatabase.LoadAssetAtPath<AnimationClip>(path) != null) AssetDatabase.DeleteAsset(path);

            var clip = new AnimationClip { frameRate = 120f };
            var binding = EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite");
            var keys = new ObjectReferenceKeyframe[frames.Length + 1];
            for (int i = 0; i < frames.Length; i++)
                keys[i] = new ObjectReferenceKeyframe { time = i / fps, value = S("Pet/pet_" + frames[i]) };
            keys[frames.Length] = new ObjectReferenceKeyframe { time = frames.Length / fps, value = S("Pet/pet_" + frames[frames.Length - 1]) };
            AnimationUtility.SetObjectReferenceCurve(clip, binding, keys);

            var settings = AnimationUtility.GetAnimationClipSettings(clip);
            settings.loopTime = loop;
            AnimationUtility.SetAnimationClipSettings(clip, settings);

            AssetDatabase.CreateAsset(clip, path);
            return clip;
        }

        // ---------------- 打包設定 ----------------

        static void ConfigurePlayer()
        {
            PlayerSettings.productName = "默默";
            PlayerSettings.runInBackground = true;
            PlayerSettings.visibleInBackground = true;
            PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
            PlayerSettings.defaultIsNativeResolution = false;
            PlayerSettings.defaultScreenWidth = 1280;
            PlayerSettings.defaultScreenHeight = 720;
            PlayerSettings.resizableWindow = false;
            PlayerSettings.allowFullscreenSwitch = false;
            // 透明視窗一定要關掉 Flip Model，而且要用 DirectX 11（DX12 會強制開 Flip Model）
            PlayerSettings.useFlipModelSwapchain = false;
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.StandaloneWindows64, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.StandaloneWindows64, new[] { GraphicsDeviceType.Direct3D11 });
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.StandaloneWindows, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.StandaloneWindows, new[] { GraphicsDeviceType.Direct3D11 });

            // 讓聊天視窗可以用注音等輸入法：輸入設定改成新舊兩種都開（Both）
            var ps = Unsupported.GetSerializedAssetInterfaceSingleton("PlayerSettings");
            if (ps != null)
            {
                var pso = new SerializedObject(ps);
                var aih = pso.FindProperty("activeInputHandler");
                if (aih != null && aih.intValue == 1)
                {
                    aih.intValue = 2;
                    pso.ApplyModifiedPropertiesWithoutUndo();
                    needRestart = true;
                }
            }
#if UNITY_2022_1_OR_NEWER
            // 聊天是連到自己電腦上的電腦版默默（http://127.0.0.1），要允許 http
            PlayerSettings.insecureHttpOption = InsecureHttpOption.AlwaysAllowed;
#endif

            // 如果專案是 URP：關掉 HDR，不然透明的 alpha 會不見
            DisableHdr(GraphicsSettings.currentRenderPipeline);
            for (int i = 0; i < QualitySettings.names.Length; i++)
                DisableHdr(QualitySettings.GetRenderPipelineAssetAt(i));
            AssetDatabase.SaveAssets();
        }

        static void DisableHdr(RenderPipelineAsset rp)
        {
            if (rp == null) return;
            var so = new SerializedObject(rp);
            var p = so.FindProperty("m_SupportsHDR");
            if (p == null) return;
            p.boolValue = false;
            so.ApplyModifiedPropertiesWithoutUndo();
            EditorUtility.SetDirty(rp);
        }

        // ---------------- 場景 ----------------

        static Font BuiltinFont()
        {
            Font f = null;
            try { f = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); } catch { }
            if (f == null) { try { f = Resources.GetBuiltinResource<Font>("Arial.ttf"); } catch { } }
            return f;
        }

        static void FitCollider(GameObject go, Sprite sprite)
        {
            var col = go.AddComponent<BoxCollider2D>();
            if (sprite == null) return;
            col.size = sprite.bounds.size;
            col.offset = sprite.bounds.center;
        }

        static void BuildScene(AnimatorController ctrl)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // 攝影機
            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            camGo.transform.position = new Vector3(0f, 0f, -10f);
            var cam = camGo.AddComponent<Camera>();
            cam.orthographic = true;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.36f, 0.39f, 0.43f, 1f); // 編輯器裡的灰色；打包後會自動變透明
            cam.allowHDR = false;
            cam.allowMSAA = false;
            var pc = camGo.AddComponent<PixelCamera>();
            pc.pixelsPerUnit = PPU;
            pc.scale = 3;

            // 默默
            var petGo = new GameObject("默默");
            var sr = petGo.AddComponent<SpriteRenderer>();
            sr.sprite = S("Pet/pet_idle_0");
            sr.sortingOrder = 100;
            var animator = petGo.AddComponent<Animator>();
            animator.runtimeAnimatorController = ctrl;
            var petCol = petGo.AddComponent<BoxCollider2D>();
            petCol.size = new Vector2(34f / PPU, 30f / PPU);
            petCol.offset = new Vector2(0f, 15f / PPU);
            var pet = petGo.AddComponent<PetController>();
            pet.heartSprite = S("UI/heart");
            petGo.transform.position = new Vector3(-3f, -4f, 0f);

            // 房間
            var roomGo = new GameObject("房間");
            roomGo.transform.position = new Vector3(3f, 0f, 0f);
            var room = roomGo.AddComponent<RoomController>();
            var bgGo = new GameObject("背景");
            bgGo.transform.SetParent(roomGo.transform, false);
            var bsr = bgGo.AddComponent<SpriteRenderer>();
            bsr.sprite = S("Room/room_background");
            bsr.sortingOrder = -1000;
            FitCollider(bgGo, bsr.sprite);

            var fl = new GameObject("FloorLeft");
            fl.transform.SetParent(roomGo.transform, false);
            fl.transform.localPosition = new Vector3(-4.4f, -2.75f, 0f);
            var fr = new GameObject("FloorRight");
            fr.transform.SetParent(roomGo.transform, false);
            fr.transform.localPosition = new Vector3(4.4f, -2.75f, 0f);
            room.background = bsr;
            room.floorLeft = fl.transform;
            room.floorRight = fr.transform;
            room.pet = pet;

            foreach (var f in Furniture)
            {
                var go = new GameObject(f.label);
                go.transform.SetParent(roomGo.transform, false);
                go.transform.localPosition = new Vector3(f.x, f.y, 0f);
                var fsr = go.AddComponent<SpriteRenderer>();
                fsr.sprite = S("Furniture/" + f.sprite);
                FitCollider(go, fsr.sprite);
                var item = go.AddComponent<RoomItem>();
                item.id = f.id;
                item.alwaysBehind = f.behind;
            }

            // 對話泡泡
            var canvasGo = new GameObject("對話泡泡");
            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 10;
            canvas.pixelPerfect = true;
            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ConstantPixelSize;
            scaler.scaleFactor = 1f;
            scaler.referencePixelsPerUnit = PPU;

            var boxGo = new GameObject("Bubble", typeof(RectTransform));
            boxGo.transform.SetParent(canvasGo.transform, false);
            var rt = (RectTransform)boxGo.transform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.zero;
            rt.pivot = new Vector2(0.5f, 0f);
            rt.sizeDelta = new Vector2(280f, 60f);
            var img = boxGo.AddComponent<Image>();
            img.sprite = S("UI/bubble");
            img.type = Image.Type.Sliced;
            img.pixelsPerUnitMultiplier = 1f / 3f;
            img.raycastTarget = false;
            var vlg = boxGo.AddComponent<VerticalLayoutGroup>();
            vlg.padding = new RectOffset(18, 18, 12, 16);
            vlg.childAlignment = TextAnchor.MiddleCenter;
            vlg.childControlWidth = true;
            vlg.childControlHeight = true;
            vlg.childForceExpandWidth = true;
            vlg.childForceExpandHeight = false;
            var fit = boxGo.AddComponent<ContentSizeFitter>();
            fit.horizontalFit = ContentSizeFitter.FitMode.Unconstrained;
            fit.verticalFit = ContentSizeFitter.FitMode.PreferredSize;

            var txtGo = new GameObject("Text", typeof(RectTransform));
            txtGo.transform.SetParent(boxGo.transform, false);
            var txt = txtGo.AddComponent<Text>();
            txt.font = BuiltinFont();
            txt.fontSize = 20;
            txt.lineSpacing = 1.1f;
            txt.color = new Color32(58, 42, 48, 255);
            txt.alignment = TextAnchor.MiddleCenter;
            txt.horizontalOverflow = HorizontalWrapMode.Wrap;
            txt.verticalOverflow = VerticalWrapMode.Overflow;
            txt.raycastTarget = false;
            txt.text = "……";

            var bubble = canvasGo.AddComponent<SpeechBubble>();
            bubble.pet = pet;
            bubble.box = rt;
            bubble.text = txt;
            bubble.image = img;
            pet.bubble = bubble;
            pet.room = room;

            // 桌面控制：透明視窗、滑鼠、右鍵選單
            var deskGo = new GameObject("桌面控制");
            var tw = deskGo.AddComponent<TransparentWindow>();
            var di = deskGo.AddComponent<DesktopInteraction>();
            var menu = deskGo.AddComponent<PetMenu>();
            di.pet = pet;
            di.room = room;
            di.menu = menu;
            di.window = tw;
            menu.desktop = di;
            menu.pet = pet;
            menu.room = room;

            BuildChat(pet, deskGo);

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            Selection.activeGameObject = petGo;
        }
            // ---------------- 聊天視窗 ----------------

        static RectTransform NewUI(string name, Transform parent)
        {
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            return (RectTransform)go.transform;
        }

        static void Place(RectTransform r, Vector2 aMin, Vector2 aMax, Vector2 offMin, Vector2 offMax)
        {
            r.anchorMin = aMin;
            r.anchorMax = aMax;
            r.offsetMin = offMin;
            r.offsetMax = offMax;
        }

        static Text NewText(Transform parent, string name, string text, int size, Color color, TextAnchor align)
        {
            var r = NewUI(name, parent);
            var t = r.gameObject.AddComponent<Text>();
            t.font = BuiltinFont();
            t.text = text;
            t.fontSize = size;
            t.color = color;
            t.alignment = align;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            return t;
        }

        static Button NewButton(Transform parent, string name, string label, Color bg, Color fg, int size)
        {
            var r = NewUI(name, parent);
            var img = r.gameObject.AddComponent<Image>();
            img.color = bg;
            var b = r.gameObject.AddComponent<Button>();
            b.targetGraphic = img;
            var t = NewText(r, "Text", label, size, fg, TextAnchor.MiddleCenter);
            Place((RectTransform)t.transform, Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero);
            return b;
        }

        static void BuildChat(PetController pet, GameObject deskGo)
        {
            var ink = new Color32(58, 42, 48, 255);
            var red = new Color32(156, 74, 82, 255);
            var paper = new Color32(248, 247, 244, 255);

            if (deskGo.GetComponent<MomoLink>() == null) deskGo.AddComponent<MomoLink>();

            if (Find<UnityEngine.EventSystems.EventSystem>() == null)
            {
                var es = new GameObject("EventSystem");
                es.AddComponent<UnityEngine.EventSystems.EventSystem>();
#if ENABLE_INPUT_SYSTEM
                es.AddComponent<UnityEngine.InputSystem.UI.InputSystemUIInputModule>();
#else
                es.AddComponent<UnityEngine.EventSystems.StandaloneInputModule>();
#endif
            }

            var canvasGo = new GameObject("聊天視窗");
            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 20;
            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ConstantPixelSize;
            scaler.scaleFactor = 1f;
            scaler.referencePixelsPerUnit = PPU;
            canvasGo.AddComponent<GraphicRaycaster>();

            // 外框
            var panel = NewUI("Panel", canvasGo.transform);
            panel.anchorMin = panel.anchorMax = Vector2.zero;
            panel.pivot = new Vector2(0.5f, 0.5f);
            panel.sizeDelta = new Vector2(380f, 440f);
            var frame = panel.gameObject.AddComponent<Image>();
            frame.sprite = S("UI/bubble");
            frame.type = Image.Type.Sliced;
            frame.pixelsPerUnitMultiplier = 1f / 3f;

            // 標題列
            var titleBar = NewUI("TitleBar", panel);
            Place(titleBar, new Vector2(0, 1), new Vector2(1, 1), new Vector2(12, -48), new Vector2(-12, -12));
            titleBar.gameObject.AddComponent<Image>().color = red;
            var title = NewText(titleBar, "Title", "跟默默聊天", 18, Color.white, TextAnchor.MiddleLeft);
            Place((RectTransform)title.transform, Vector2.zero, Vector2.one, new Vector2(12, 0), new Vector2(-44, 0));
            var close = NewButton(titleBar, "Close", "×", red, Color.white, 22);
            Place((RectTransform)close.transform, new Vector2(1, 0), new Vector2(1, 1), new Vector2(-36, 0), Vector2.zero);

            // 聊天紀錄
            var scrollR = NewUI("Scroll", panel);
            Place(scrollR, Vector2.zero, Vector2.one, new Vector2(14, 70), new Vector2(-14, -54));
            scrollR.gameObject.AddComponent<Image>().color = paper;
            var scroll = scrollR.gameObject.AddComponent<ScrollRect>();
            scroll.horizontal = false;
            scroll.movementType = ScrollRect.MovementType.Clamped;
            scroll.scrollSensitivity = 24f;
            var viewport = NewUI("Viewport", scrollR);
            Place(viewport, Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero);
            viewport.gameObject.AddComponent<RectMask2D>();
            var content = NewUI("Content", viewport);
            content.anchorMin = new Vector2(0, 1);
            content.anchorMax = new Vector2(1, 1);
            content.pivot = new Vector2(0.5f, 1f);
            content.offsetMin = Vector2.zero;
            content.offsetMax = Vector2.zero;
            var vlg = content.gameObject.AddComponent<VerticalLayoutGroup>();
            vlg.padding = new RectOffset(10, 10, 8, 8);
            vlg.childControlWidth = true;
            vlg.childControlHeight = true;
            vlg.childForceExpandWidth = true;
            vlg.childForceExpandHeight = false;
            var cfit = content.gameObject.AddComponent<ContentSizeFitter>();
            cfit.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            var log = NewText(content, "Log", "", 17, ink, TextAnchor.UpperLeft);
            log.supportRichText = true;
            log.lineSpacing = 1.15f;
            scroll.viewport = viewport;
            scroll.content = content;

            // 輸入框
            var inputR = NewUI("Input", panel);
            Place(inputR, new Vector2(0, 0), new Vector2(1, 0), new Vector2(14, 14), new Vector2(-88, 58));
            var inputBg = inputR.gameObject.AddComponent<Image>();
            inputBg.color = Color.white;
            var input = inputR.gameObject.AddComponent<InputField>();
            input.targetGraphic = inputBg;
            var itext = NewText(inputR, "Text", "", 17, ink, TextAnchor.MiddleLeft);
            itext.supportRichText = false;
            Place((RectTransform)itext.transform, Vector2.zero, Vector2.one, new Vector2(10, 4), new Vector2(-10, -4));
            var ph = NewText(inputR, "Placeholder", "打字跟她說話…（Enter 送出）", 16, new Color32(160, 150, 140, 255), TextAnchor.MiddleLeft);
            ph.fontStyle = FontStyle.Italic;
            Place((RectTransform)ph.transform, Vector2.zero, Vector2.one, new Vector2(10, 4), new Vector2(-10, -4));
            input.textComponent = itext;
            input.placeholder = ph;
            input.lineType = InputField.LineType.MultiLineSubmit;

            var send = NewButton(panel, "Send", "送出", red, Color.white, 17);
            Place((RectTransform)send.transform, new Vector2(1, 0), new Vector2(1, 0), new Vector2(-80, 14), new Vector2(-14, 58));

            var chat = canvasGo.AddComponent<ChatPanel>();
            chat.panel = panel;
            chat.title = title;
            chat.log = log;
            chat.scroll = scroll;
            chat.input = input;
            chat.sendButton = send;
            chat.closeButton = close;
            chat.pet = pet;
        }
    }
}

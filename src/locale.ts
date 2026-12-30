import { createElement, Fragment, type ElementType } from "react";
export { Fragment };
export type Language = "zh-CN" | "en" | "ja";
let column = 0;
export function language(id: Language) {
  column = id === "en" ? 1 : id === "ja" ? 2 : 0;
  document.documentElement.lang = id;
  document.title = [
    "ImageFusion Studio · 本地图像工作室",
    "ImageFusion Studio · Local workspace",
    "ImageFusion Studio · ローカル作業室",
  ][column];
}
const phrases = new Map<string, string[]>();
const lexicon = `
上一张已保存到作品，当前画布未改变|Previous result saved to Gallery. Current canvas unchanged.|前の結果を作品に保存しました。現在のキャンバスは変更されていません。
回收站|Trash|ゴミ箱
回收站为空|Trash is empty|ゴミ箱は空です
恢复作品|Restore image|作品を復元
作品已恢复|Image restored|作品を復元しました
移到回收站后可恢复图片、参数和收藏。已导出的副本不受影响。|You can restore the image, settings and favorite from Trash. Exported copies stay intact.|ゴミ箱から画像、設定、お気に入りを復元できます。書き出したコピーは残ります。
已移到回收站|Moved to Trash|ゴミ箱に移動しました
撤销删除|Undo deletion|削除を取り消す
可恢复本版本起删除的作品。旧版删除的图片仍在 data/trash。|Restore images deleted since this update. Older deletions are in data/trash.|このバージョン以降に削除した画像を復元できます。以前の画像は data/trash にあります。
上一页|Previous page|前のページ
下一页|Next page|次のページ
正在读取…|Loading…|読み込み中…
⇄ 横竖互换|⇄ Swap dimensions|⇄ 縦横を入れ替え
拖动缩略图排序，点编号替换单张|Drag to reorder. Click a number to replace.|ドラッグで並べ替え、番号を押して差し替え
替换这张参考图|Replace reference|参照画像を差し替え
· 替换|· Replace|· 差替
向前移动|Move earlier|前に移動
缺少组件 ·|Missing ·|不足 ·
同配置近期整卡峰值|Recent GPU peak for similar settings|類似設定の直近の GPU 全体ピーク
确认插件信任|Review plugin trust|プラグインの信頼を確認
查看参考控制|Reference controls|参照設定
停止生成并释放显存|Stop and release VRAM|生成を停止して VRAM を解放
停止当前生成并暂停队列以释放显存？未完成的进度会丢失，排队任务保留。|Stop this task and pause the queue to release VRAM? Unfinished progress is lost. Waiting jobs are kept.|生成を停止してキューを一時停止しますか？未完了の進捗は失われ、待機中のタスクは残ります。
每次生成任务结束后，工作室自动关闭推理进程并释放显存。|The worker closes and releases VRAM after each task.|タスク終了後に推論プロセスが終了し VRAM を解放します。
多图融合方式|Combine references|複数画像の合成方法
平均 · 推荐|Average · Recommended|平均 · 推奨
归一化平均|Normalized average|正規化平均
拼接 · 显存占用较高|Concatenate · Uses more VRAM|連結 · VRAM 使用量増
相加|Add|加算
相减 · 第一张减去其余图的均值|Subtract the average of the others from the first|最初の画像から残りの平均を減算
各图居中裁为 512×512。ControlNet 和图生图只取第一张，IP-Adapter 使用整组。|Center-cropped to 512×512. ControlNet and image to image use the first image. IP-Adapter uses all.|各画像は中央で 512×512 に切り抜きます。ControlNet と画像生成は 1 枚目、IP-Adapter は全画像を使用します。
添加人物参考图|Add IP-Adapter reference|人物参照を追加
移除人物参考图|Remove IP-Adapter reference|人物参照を外す
清空参考图|Clear references|参照画像をクリア
仅参考人物，从空白画布生成|Reference only · Start on an empty canvas|人物のみ参照、空のキャンバスから生成
第一张作底图，整组用于人物参考|Use the first image as the base and all images as references|1 枚目を元画像、全画像を人物参照に使用
缺少 IP-Adapter 插件，目前只能导出工作流。|IP-Adapter plugin missing. Export only.|IP-Adapter 未導入。書き出しのみ。
多选 2–6 张使用 IP-Adapter，默认平均融合。|Choose 2–6 images for IP-Adapter. Default is average.|IP-Adapter は 2～6 枚。標準は平均。
图生图使用一张底图。多图需另配 IP-Adapter 和 CLIP Vision。|Use one base image. Multiple references require IP-Adapter and CLIP Vision.|元画像は 1 枚。複数参照には IP-Adapter と CLIP Vision が必要です。
大画布可能重复构图或耗尽显存，建议先试 1024×1024。|Large canvases can repeat subjects or run out of VRAM. Try 1024×1024 first.|大きな画像は構図の繰り返しや VRAM 不足の可能性があります。まず 1024×1024 をお試しください。
Turbo 使用固定引导，负面提示词不参与采样。|Turbo uses fixed guidance. Negative prompts are inactive.|Turbo のガイダンスは固定。ネガティブ指定は無効です。
区域提示词、参考控制与负面提示词见高级选项。|Find regions, reference controls and negative prompts under Advanced.|領域指定、参照制御、ネガティブ指定は詳細設定にあります。
画风参考图|Style references|画風参照画像
添加画风参考图|Add style references|画風参照画像を追加
移除画风参考图|Remove style reference|画風参照画像を外す
最多 6 张画风参考图，请先移除多余图片|Up to six style references. Remove an image first.|画風参照は最大 6 枚です。先に画像を外してください。
图生图只保留第一张，继续吗？|Image to image keeps only the first image. Continue?|画像から生成に切り替えると最初の 1 枚だけ残ります。続行しますか？
建议 1–2 张，可拖入或粘贴追加。|1–2 recommended. Drop or paste to add.|推奨は 1～2 枚。ドロップや貼り付けで追加できます。
3–6 张为实验模式，显存占用较高，效果不稳时请减至 2 张。|3–6 images are experimental and require more VRAM. Try two if results vary.|3～6 枚は試験的な機能で VRAM を多く使います。不安定な場合は 2 枚に減らしてください。
所有参考图共用一个权重。|One strength applies to all references.|強さは全画像共通です。
更换整组|Replace all|すべて差し替える
清空画风参考图|Clear style references|画風参照をすべて外す
本地多图扩展，生成效果取决于模型和显存。|Local multi-image extension. Results depend on the model and VRAM.|複数画像は独自拡張です。結果はモデルと VRAM に依存します。
推荐 2 张。多选 2–6 张自动切换到画风参考。|Two recommended. Select 2–6 images to switch to style reference.|2～6 枚を選択すると画風参照に切り替わります。
使用 Krea 2 Turbo？|Use Krea 2 Turbo?|Krea 2 Turbo を使いますか？
确认使用 Krea · 8 GB 显存未实测|Use Krea · Untested on 8 GB VRAM|Krea を使用 · VRAM 8 GB は未検証
确认试用 Krea，了解内存不足可能导致任务失败|Use Krea. Low memory may cause failures.|Krea を使用。メモリ不足で失敗することがあります
当前精度|Selected precision|現在の精度
大画布和参考图会增加内存占用。确认仅在本窗口有效，不会自动下载或生图。|Large canvases and references use more memory. Applies to this window only. Downloads and generation require separate actions.|大きな画像や参照画像はメモリ使用量が増加します。確認はこのウィンドウのみ有効です。ダウンロードや生成は自動では始まりません。
自定义尺寸|Custom size|サイズを指定
自定义尺寸…|Custom size…|サイズを指定…
宽度 (px)|Width (px)|幅 (px)
高度 (px)|Height (px)|高さ (px)
交换宽高|Swap width and height|縦横を入れ替える
锁定比例|Lock aspect ratio|縦横比を固定
匹配参考图|Match reference|参照画像に合わせる
宽高为 8 的倍数，单边 16–16384 px，画布最多约 3355 万像素。|Use multiples of 8 from 16 to 16384 px. Maximum canvas size is about 33.55 MP.|各辺は 16～16384 px で 8 の倍数。上限は約 3355 万画素。
请检查宽高范围|Check width and height|幅と高さを確認してください
超过本地画布缓冲上限|Canvas exceeds the local buffer limit|キャンバスの容量を超えています
对齐到|Align to|次のサイズに調整
应用尺寸|Apply size|サイズを適用
超出 Turbo 常用 2K 范围，可能耗尽显存或影响构图。|Above the usual 2K range. VRAM may run out or composition may suffer.|通常の 2K を超えています。VRAM 不足や構図の乱れにご注意ください。
较大画布，显存不足时请降低尺寸。|Large canvas. Reduce dimensions if VRAM runs out.|大きな画像です。VRAM が不足する場合はサイズを下げてください。
参考方式|Reference mode|参照方法
图生图 · 沿用构图|Image to image · Keep composition|画像から生成 · 構図を保持
画风参考 · 重新构图|Style reference · New composition|画風参照 · 新しい構図
画风参考 · 使用完整图片|Style reference · Full image|画風参照 · 画像全体
画风参考权重|Style weight|画風の強さ
画风参考专用 LoRA|Style reference LoRA|画風参照用 LoRA
画风参考示例使用此精度|Used in the style reference example|画風参照の例で使用
按 Comfy 官方 INT8 示例接入。|Based on the Comfy INT8 example.|Comfy の INT8 サンプルに準拠。
此精度的画风参考为实验功能，官方示例使用 INT8。|Experimental at this precision. The example uses INT8.|この精度では試験的な機能です。公式例は INT8 を使用。
切换画风参考会清除选区，继续吗？|Switching to style reference clears the mask. Continue?|画風参照に切り替えると選択範囲が消えます。続行しますか？
画风参考组件已就绪|Style reference ready|画風参照の準備完了
安装画风参考 LoRA · 457 MB|Install style LoRA · 457 MB|画風参照 LoRA を導入 · 457 MB
下载画风参考 ·|Download style reference ·|画風参照をダウンロード ·
叠加 4|Layer 4|レイヤー 4
叠加 5|Layer 5|レイヤー 5
叠加 6|Layer 6|レイヤー 6
叠加 7|Layer 7|レイヤー 7
增强|Enhance|高画質化
创作|Create|生成
模型|Models|モデル
作品|Gallery|作品
设置|Settings|設定
本地工作室|Local studio|ローカル
桌面工作室|Desktop studio|デスクトップ
按需下载 · 不上传图片|On-demand downloads · Images stay local|必要時に取得 · 画像は端末内のみ
仅在本机运行|Runs locally|端末内で実行
图片只在本机处理|Images stay on your device|画像は端末内で処理
设置与硬件|Settings & hardware|設定とハードウェア
使用指南|Guide|ガイド
切换深色|Dark theme|ダークテーマ
切换浅色|Light theme|ライトテーマ
本机信息|System|システム
独立显卡|Graphics card|GPU
未检测到 NVIDIA|No NVIDIA GPU detected|NVIDIA GPU 未検出
可用 / 总显存|Free / total VRAM|空き / 合計 VRAM
可用 / 总内存|Free / total RAM|空き / 合計 RAM
可用磁盘|Free disk space|ディスク空き容量
未识别|Unknown|不明
未安装|Not installed|未インストール
引擎|Engine|エンジン
本地引擎|Local engine|ローカルエンジン
已安装|Installed|インストール済み
浏览器模式|Browser|ブラウザー
普通版|Standard|標準
叠加 8|Layer 8|レイヤー 8
专业版|Pro|プロ
界面模式|Interface|画面モード
退出工作室|Exit studio|終了
退出工作室？|Exit studio?|終了しますか？
将停止本地服务，已保存的图片不会丢失。|The local service will stop. Saved images are kept.|ローカルサービスを停止します。保存した画像は残ります。
将停止当前任务并清空等待队列。未完成的下载可以稍后继续。|This stops the current job and clears the queue. Downloads can resume later.|処理を停止し、キューを消去します。ダウンロードは再開できます。
刷新|Refresh|更新
确认退出|Exit|終了する
返回|Back|戻る
取消|Cancel|キャンセル
关闭|Close|閉じる
继续|Continue|続ける
知道了|Got it|了解
导出 PNG|Export PNG|PNG 書き出し
打包导出|Export ZIP|一括書き出し
打开目录|Open folder|フォルダーを開く
画质增强|Enhance image|画質を向上
增强模式|Enhancement|モード
批量导入|Import batch|一括読み込み
保真放大|Faithful upscale|原画重視
细节增强|Enhance detail|細部強調
动漫线条与色块，优先保留原画|Preserve original lines and flat colors|線や塗りを維持
补全细节，可能改变五官或纹理|Adds detail and may change facial features or textures|顔や質感が変わる場合があります
放大倍率|Scale|拡大率
自定义放大倍率|Custom scale|倍率を入力
Real-ESRGAN · 原生 4×|Real-ESRGAN · Native 4×|Real-ESRGAN · ネイティブ 4×
SeedVR2 · 目标尺寸|SeedVR2 · Target size|SeedVR2 · 出力サイズ
先按原生 4× 处理，再缩至目标尺寸。|Upscaled at 4×, then resized to the target.|4 倍に拡大後、指定サイズに縮小します。
超过 4× 的部分由插值放大，不会增加模型细节。|Above 4×, interpolation adds no model detail.|4 倍を超える部分は補間拡大です。
请输入至少 1 倍的倍率，支持小数。|Enter a scale of at least 1. Decimals are allowed.|1 以上の倍率を入力してください。小数も使えます。
大图会占用较多显存，可直接尝试。显存不足时请降低倍率。|Large outputs need more VRAM. If memory runs out, reduce the scale.|大きな出力には多くの VRAM が必要です。不足時は倍率を下げてください。
原生 4× 处理需要较多内存，可直接尝试。内存不足时请缩小原图。|Native 4× uses more memory. If needed, reduce the input size.|4 倍処理には多くのメモリが必要です。不足時は入力を小さくしてください。
推理模型|Model|推論モデル
换图|Replace|画像変更
输入图|Input|入力
原图|Original|元画像
示例|Example|サンプル
超分 2×|Upscaled 2×|超解像 2×
打开自己的图片|Open an image|画像を開く
用作参考|Use as reference|参照に使う
提取描述|Caption|説明を抽出
重新查看示例|Show sample|サンプルに戻す
松开导入图片|Drop to import|ドロップして読み込む
局部取用|Composite|部分合成
图像创作|Create image|画像生成
绘画模型|Image model|画像モデル
新建画布|New canvas|新規キャンバス
临时画布|Unsaved canvas|一時キャンバス
Krea 2 Turbo · NVFP4 量化版|Krea 2 Turbo · NVFP4|Krea 2 Turbo · NVFP4 量子化
Illustrious XL · 光辉|Illustrious XL|Illustrious XL
本地 SDXL|Local SDXL|ローカル SDXL
文生图 · 图生图 · 重绘|Text, image & inpainting|テキスト・画像・修復
自备 SDXL · 仅加载可信文件|Local SDXL · Use trusted files|信頼できる SDXL のみ
安装详情|Details|詳細
已就绪|Ready|準備完了
中文选词|Tag picker|タグ選択
从图提词|Tag image|タグ抽出
选画风|Style|画風
画面描述|Prompt|プロンプト
配方|Presets|プリセット
填入示例|Example|例文
推荐英文标签，用逗号分隔…|English tags, separated by commas…|英語のタグをカンマで区切る…
用英文描述你想要的场景…|Describe a scene in English…|英語でシーンを説明…
图片尺寸|Image size|画像サイズ
描述已就绪，确认后即可创作|Your prompt is ready|プロンプト入力済み
高级选项|Advanced|詳細設定
导入参考图|Add reference|参照画像を追加
参考图|Reference|参照画像
移除参考图|Remove reference|参照画像を削除
用当前图片作参考？|Use this image as reference?|参照画像にしますか？
继续创作|Continue|生成へ
局部重绘|Inpaint|部分修復
使用选区|Apply mask|選択を適用
重绘选区|Inpaint area|選択範囲を修復
画笔|Brush|ブラシ
橡皮|Eraser|消しゴム
魔棒|Magic wand|自動選択
撤销一笔|Undo stroke|一筆戻す
清空|Clear|クリア
选区|Mask|マスク
重绘强度|Denoise|変化の強さ
负面提示词|Negative prompt|ネガティブプロンプト
参考控制|Reference controls|参照制御
控制图来源|Control image|制御画像
提取轮廓 · Canny|Canny edges|輪郭抽出 · Canny
直接使用控制图（姿态、深度等）|Use pose or depth map directly|ポーズ・深度マップを直接使用
人物参考预设|Character preset|人物プリセット
姿态图预设|Pose preset|ポーズプリセット
刷新本地模型|Refresh models|モデル更新
区域提示词 ·|Regional prompts ·|領域プロンプト ·
添加区域|Add region|領域を追加
移除|Remove|削除
开始创作|Generate|生成開始
开始增强|Enhance|処理開始
准备本地创作|Set up generation|生成環境を準備
准备本地增强|Set up enhancement|拡大環境を準備
正在处理|Processing|処理中
正在准备|Preparing|準備中
加入队列|Queue|キューに追加
任务队列|Job queue|タスクキュー
暂停队列|Pause queue|一時停止
恢复队列|Resume queue|再開
暂停|Paused|停止中
已暂停|Paused|停止中
自动运行|Running|自動実行
取消当前|Cancel job|処理を中止
暂无记录|No history|履歴なし
移到最前|Move to top|先頭へ
移出队列|Remove job|キューから削除
按顺序在本机处理，最多等待 12 项。暂停后会先完成当前任务。退出工作室将清空队列。|Up to 12 jobs can wait. Pausing lets the current job finish. Exiting clears the queue.|最大 12 件待機できます。一時停止すると実行中の処理のみ完了します。終了時にキューを消去します。
本次运行 · 最近 10 项|Session · Last 10 jobs|今回の履歴 · 直近 10 件
成图保存在作品页。重试只处理未完成的输入。|See Gallery for results. Retry processes only unfinished inputs.|結果は作品に保存されます。未完了分のみ再試行します。
工作流|Workflow|ワークフロー
工程|Projects|プロジェクト
创作工程|Projects|プロジェクト
工程名称|Project name|プロジェクト名
保存为工程|Save project|保存
另存副本|Save a copy|コピーを保存
立即保存|Save now|今すぐ保存
已保存|Saved|保存済み
待保存|Pending|保存待ち
恢复上一版|Restore previous|前の版に戻す
转为临时画布|Continue as draft|下書きに切り替え
临时草稿|Local drafts|下書き
草稿已保存|Draft saved|下書き保存済み
恢复草稿|Resume draft|下書きを復元
当前草稿|Current draft|現在の下書き
删除草稿|Delete draft|下書きを削除
已保存的工程|Saved projects|保存済みプロジェクト
保存|Save|保存
保存工程 (Ctrl+S)|Save project (Ctrl+S)|プロジェクトを保存 (Ctrl+S)
添加模型|Add model|モデル追加
打开底模文件夹，放入 SDXL .safetensors 后刷新|Open folder, add SDXL .safetensors and refresh|フォルダーに SDXL .safetensors を追加して更新
确认使用 Krea|Confirm Krea|Krea の使用を確認
本窗口确认使用|Enable in this window|このウィンドウで有効化
删除作品|Delete image|作品を削除
删除这张作品？|Delete this image?|この作品を削除しますか？
作品预览|Preview|プレビュー
返回作品|Back to gallery|作品に戻る
在新画布编辑|Edit on new canvas|新しいキャンバスで編集
打开增强|Open in Enhance|高画質化で開く
更改尺寸会清除当前选区，继续吗？|Resizing will clear the selection. Continue?|サイズを変更すると選択範囲が消えます。続けますか？
移除参考图会清除当前选区，继续吗？|Removing the reference clears the selection. Continue?|参照画像を削除すると選択範囲が消えます。続けますか？
替换参考图会清除当前选区，继续吗？|Replacing the reference clears the selection. Continue?|参照画像を変更すると選択範囲が消えます。続けますか？
确定清除当前选区？|Clear this selection?|選択範囲を消去しますか？
套用配方会替换目标模型的参考图和选区，继续吗？|Replace the target model’s reference and selection?|選択したモデルの参照画像と選択範囲を置き換えますか？
放弃本次未确认的选区修改？|Discard unconfirmed selection changes?|未確定の変更を破棄しますか？
删除工程|Delete project|プロジェクトを削除
我的配方|My presets|プリセット一覧
当前设置|Current settings|現在の設定
给这套设置起个名字|Preset name|プリセット名
配方名称|Preset name|プリセット名
保存当前|Save current|設定を保存
套用配方|Apply preset|適用
保留当前画面描述|Keep current prompt|プロンプトを維持
导入工作流|Import workflow|読み込み
导出工作流|Export workflow|書き出し
模型管理|Manage models|モデル管理
本机环境|Local setup|ローカル環境
维护组件|Component|コンポーネント
检查引擎入口|Check engine|エンジンを確認
检测 CUDA 和节点|Check CUDA & nodes|CUDA とノードを確認
校验本地文件|Verify files|ファイル検証
校验并导入|Verify & import|検証して読み込む
已有模型目录|Existing model folder|モデルフォルダー
安装|Install|インストール
详情|Details|詳細
实验|Beta|試験版
模型说明与许可 ↗|Model card & license ↗|モデル情報とライセンス ↗
查看补装清单|Review missing files|不足ファイルを確認
查看问题|Review problem|問題を確認
备份异常项|Back up invalid files|異常ファイルをバックアップ
确认移至备份|Move to backup|バックアップに移動
本地作品|Local gallery|ローカル作品
全部|All|すべて
收藏|Favorites|お気に入り
合成图|Composite|合成結果
底图|Base|元画像
候选图|Candidate|候補
来源图|Sources|ソース
差异图|Difference|差分
取用来源|Sources|ソース一覧
添加改图|Add version|画像を追加
图层与对齐|Layers & alignment|レイヤーと位置合わせ
打开工程|Open file|ファイルを開く
保存图层 .ifs|Save .ifs|.ifs 保存
下移一层|Move down|下へ
上移一层|Move up|上へ
混合模式|Blend mode|合成モード
正常|Normal|通常
正片叠底|Multiply|乗算
滤色|Screen|スクリーン
自动对齐|Auto-align|自動位置合わせ
偏移归零|Reset offset|位置をリセット
取用笔|Paint|適用ブラシ
还原笔|Restore|修復ブラシ
锁定底图透明度|Lock base alpha|元の透明度を維持
存入作品|Save to gallery|作品に保存
继续编辑|Keep editing|編集を続ける
放弃修改|Discard|破棄
适应|Fit|全体表示
对比|Compare|比較
用这张图创作|Create from this image|この画像から生成
拖动中线对比 Real-ESRGAN 2× 效果 · 支持拖入或粘贴图片|Drag to compare Real-ESRGAN 2× · Drop or paste an image|中央の線をドラッグして 2 倍拡大を比較 · ドロップ、貼り付けに対応
选词或写描述，开始本地创作|Pick tags or enter a prompt to start|タグを選ぶかプロンプトを入力
可调采样和增强参数，查看、导出工作流。|Adjust sampling and enhancement settings. Inspect and export workflows.|サンプリングと拡大の調整、ワークフローの確認と書き出し。
保留创作与增强工具，收起工作流面板。|Keep image tools visible and hide workflow controls.|生成と拡大だけを表示し、詳細設定を隠します。
切换保留当前设置和选区。下次启动沿用此模式。|Keeps your settings and mask. This mode is remembered.|設定と選択範囲を保持し、次回もこのモードを使用します。
单次只运行一个任务。任务结束后关闭推理进程，释放资源。再次启动会需要一些时间。|Jobs run one at a time. The engine closes after each job to free memory. Restarting takes a moment.|処理は順番に実行します。完了後にエンジンを閉じるため、再起動に少し時間がかかります。
你的第一张作品将出现在这里|Your first image will appear here|最初の作品がここに表示されます
去增强|Enhance an image|高画質化へ
仅看收藏|Favorites only|お気に入りのみ
搜索提示词、文件名或模型|Search prompts, filenames or models|プロンプト・ファイル名・モデルを検索
没有符合条件的作品|No matching images|一致する作品がありません
逐项安装，下载前可查看完整文件清单。文件通过 SHA-256 校验后才会加载。|Review files before downloading. Managed models are verified with SHA-256.|取得前にファイルを確認できます。管理対象モデルは SHA-256 で検証します。
安装本地引擎|Install local engine|エンジンをインストール
暂未检测到 NVIDIA 独显，请先检查驱动。|NVIDIA GPU not detected. Check your driver.|NVIDIA GPU が見つかりません。ドライバーを確認してください。
本次还需下载|Remaining|残り
磁盘可用|Free disk|ディスク空き容量
重新校验|Verify again|再検証
确认下载|Confirm download|ダウンロード
继续下载|Resume download|ダウンロードを再開
继续校验|Resume verification|検証を再開
仅支持 Windows x64|Windows x64 only|Windows x64 のみ
可用空间不足，请清理磁盘后重试。|Not enough disk space. Free space and try again.|空き容量が不足しています。
模型说明与许可 ↗|Model & license ↗|モデル情報・ライセンス ↗
清空|Clear|クリア
请选择模型目录内的 safetensors 文件名|Choose a local safetensors file|ローカルの safetensors を選択
从图提词 · WD ViT v3|Tag image · WD ViT v3|タグ抽出 · WD ViT v3
二次元绘画，支持参考图和 LoRA|Anime art with references and LoRA|参照画像と LoRA 対応のアニメイラスト
从插画推测标签，单独运行，不占用显卡推理引擎|Extract tags on CPU without the GPU engine|GPU エンジンを使わず CPU でタグを抽出
保存提示词、画风、LoRA 和参数。参考图和选区不写入配方。|Save prompts, style, LoRA and settings. References and masks are excluded.|プロンプト・画風・LoRA・設定を保存。画像とマスクは含みません。
JSON · 含所选配方的提示词及模型文件名|JSON includes prompts and model filenames|JSON に説明文とモデル名が含まれます
首次保存后自动记录创作参数、参考图和已确认的重绘笔迹。成图从作品库读取。切换标签前会先保存。|Autosaves settings, references and applied masks. Results load from Gallery. Switching projects saves first.|設定・参照画像・適用済みマスクを自動保存。切り替え前にも保存します。
调好一张图后，把喜欢的设置留在这里。|Save a setup here for later use.|気に入った設定を保存できます。
已保存在本机|Saved locally|ローカルに保存しました
已导入，核对后再套用配方|Imported. Review before applying.|読み込み完了。確認して適用してください。
关闭配方|Close presets|プリセットを閉じる
关闭工作流|Close workflow|ワークフローを閉じる
撤销配方|Undo preset|適用を取り消す
采样生成|Sampling|サンプリング
采样步数|Steps|ステップ数
应用参数|Apply settings|設定を適用
准备本地图片…|Preparing images…|画像を準備中…
贴入|Paste|貼り付け
开始分块精修|Refine tiles|分割して仕上げ
开始精修|Refine|仕上げ
再试一次|Retry|再試行
仅在本机处理|Processed locally|端末内で処理
正在导出|Exporting|書き出し中
正在读取工作流…|Loading workflow…|読み込み中…
模型缺失或校验失败|Model missing or verification failed|モデルが見つからないか検証に失敗しました
`;
for (const row of lexicon.trim().split("\n")) {
  const fields = row.split("|");
  phrases.set(fields[0], fields);
}
export function tr(value: string) {
  if (!column) return value;
  const k = value.trim(),
    s = phrases.get(k)?.[column];
  if (s) return value.replace(k, s);
  for (const prefix of [
    "确认下载",
    "继续下载",
    "重新校验",
    "加入队列",
    "区域提示词 ·",
  ])
    if (k.startsWith(prefix + " "))
      return value.replace(prefix, phrases.get(prefix)![column]);
  return value;
}
function display(child: unknown): unknown {
  if (typeof child === "string") return tr(child);
  if (Array.isArray(child)) return child.map(display);
  return child;
}
export function jsx(
  tag: ElementType,
  props: Record<string, any>,
  key?: string,
) {
  let a = { ...props };
  if (key !== undefined) a.key = key;
  if (column && typeof tag === "string" && !a["data-raw"]) {
    if (
      tag === "option" &&
      a.value === undefined &&
      typeof a.children === "string"
    )
      a.value = a.children;
    if (tag !== "textarea" && tag !== "code" && tag !== "pre")
      a.children = display(a.children);
    for (const k of ["title", "aria-label", "placeholder", "label"])
      if (typeof a[k] === "string") a[k] = tr(a[k]);
  }
  return createElement(tag, a);
}
export const jsxs = jsx;

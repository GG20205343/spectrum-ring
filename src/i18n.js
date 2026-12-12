/**
 * 轻量 i18n：中文是源语言，键就是中文原文。
 *
 * 为什么用中文原文当键：
 *  - HTML 里不用维护一套 key→文案的映射，改文案时不会出现「键还在、译文失效」
 *  - 漏翻的条目会自动回落到中文，不会出现空白或 undefined
 *
 * 动态字符串用 {n} 之类的占位符，例如 t('已启用 · 配色 {n}', { n: 2 })。
 */

import KO from './i18n-ko.js';
import RU from './i18n-ru.js';

export const LANGS = [
  { code: 'zh', label: '简体中文', short: '简' },
  { code: 'zh-Hant', label: '繁體中文', short: '繁' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: '日' },
  { code: 'ko', label: '한국어', short: '한' },
  { code: 'ru', label: 'Русский', short: 'RU' },
];

const TABLE = {
  /* ---------- 工具栏 ---------- */
  '选择音频': ['Audio', '音声'],
  '麦克风': ['Mic', 'マイク'],
  '跟随': ['Follow', '追従'],
  '配色': ['Palette', '配色'],
  '调色': ['Colors', '配色編集'],
  '显示': ['Display', '表示'],
  '录制': ['Record', '録画'],
  '高潮': ['Drop', 'サビ'],
  '重置': ['Reset', 'リセット'],
  '开': ['On', 'オン'],
  '关': ['Off', 'オフ'],

  /* ---------- 播放条 ---------- */
  '上一首（Shift + ←）': ['Previous (Shift + ←)', '前の曲（Shift + ←）'],
  '播放 / 暂停（空格）': ['Play / Pause (Space)', '再生 / 一時停止（Space）'],
  '下一首（Shift + →）': ['Next (Shift + →)', '次の曲（Shift + →）'],
  '倍速（↑ / ↓）': ['Speed (↑ / ↓)', '再生速度（↑ / ↓）'],
  '播放列表（L）': ['Playlist (L)', 'プレイリスト（L）'],
  '左右拖动调节倍速，双击复位': ['Drag to change speed, double-click to reset', 'ドラッグで速度変更、ダブルクリックで戻す'],
  '左右拖动升降调，每档 0.1 半音，双击复位': ['Drag to shift pitch (0.1 semitone steps), double-click to reset', 'ドラッグで移調（0.1半音刻み）、ダブルクリックで戻す'],
  '左右拖动调节音量（最高 200%，超出 100% 自动限幅），双击回到 100%': ['Drag to change volume (up to 200%, limited above 100%), double-click for 100%', 'ドラッグで音量調整（最大 200%、100% 超はリミッター）、ダブルクリックで 100%'],
  '原调': ['Original', '原音'],
  '播放': ['Play', '再生'],
  '暂停': ['Pause', '一時停止'],
  '快进': ['Forward', '早送り'],
  '快退': ['Back', '巻き戻し'],
  '倍速 ': ['Speed ', '速度 '],
  '音量': ['Volume', '音量'],
  '回到原调': ['Back to original pitch', '原音に戻す'],
  '升 ': ['+', '+'],
  '降 ': ['-', '-'],
  ' 个半音': [' semitones', ' 半音'],
  ' 秒': ['s', '秒'],

  /* ---------- 显示面板 ---------- */
  '时间': ['Clock', '時計'],
  '时间样式': ['Clock style', '時計スタイル'],
  '右下角曲名': ['Track info', '曲名表示'],
  '界面': ['Interface', 'UI'],
  '自动旋转': ['Auto orbit', '自動回転'],
  '高潮特效': ['Drop FX', 'サビ演出'],
  '光晕': ['Halo', 'ハロー'],
  '球体缩放': ['Core pulse', 'コアの脈動'],
  '精细调色': ['Fine tuning', '細かく調整'],
  '低频': ['Low', '低域'],
  '中低': ['Low-mid', '中低域'],
  '中频': ['Mid', '中域'],
  '中高': ['High-mid', '中高域'],
  '高频': ['High', '高域'],
  '自动变色': ['Auto colors', '自動変色'],
  '跟随灵敏度': ['Follow sensitivity', '追従の感度'],
  '帧率': ['Frame rate', 'フレームレート'],
  '点一下在 30 / 60 帧之间切换': ['Click to switch between 30 and 60 fps', 'クリックで 30 / 60fps を切り替え'],
  '重置倍速': ['Reset speed', '速度を戻す'],
  '重置音高': ['Reset pitch', 'ピッチを戻す'],
  '重置音量': ['Reset volume', '音量を戻す'],
  '重置跟随灵敏度': ['Reset follow sensitivity', '追従感度を戻す'],
  '加入变色循环': ['Include in color cycle', '変色サイクルに含める'],
  '参与 B 翻转': ['Use on B flip', 'B 反転で使う'],
  '翻转归正（B）': ['Flip & right (B)', '反転復帰（B）'],
  '时钟 / 曲名位置': ['Clock / title position', '時計・曲名の位置'],
  '回到默认位置': ['Back to default position', '既定の位置に戻す'],
  '位置已复位': ['Position reset', '位置を戻しました'],
  '曲名位置已复位': ['Title position reset', '曲名の位置を戻しました'],
  '拖动曲名调整位置，双击复位': ['Drag the title to move it, double-click to reset', '曲名をドラッグで移動、ダブルクリックで戻す'],
  '这个环境不支持变调，请用 Chrome / Edge 打开': ['Pitch shifting is not supported here — open it in Chrome / Edge', 'この環境ではピッチ変更に対応していません（Chrome / Edge で開いてください）'],
  '左右拖动调节跟随灵敏度，双击复位': ['Drag to change follow sensitivity, double-click to reset', 'ドラッグで追従感度を調整、ダブルクリックで戻す'],
  '自动＝每次换一种 · 其他＝只放这一种': ['Auto = one type per drop · others = only that one', '自動＝毎回1種類 · 他＝その1種類だけ'],
  '光晕已开': ['Halo on', 'ハローオン'],
  '光晕已关': ['Halo off', 'ハローオフ'],
  '高潮特效已关闭': ['Drop FX is off', 'サビ演出はオフです'],
  '画质': ['Quality', '画質'],
  '语言': ['Language', '言語'],
  '高': ['High', '高'],
  '中': ['Mid', '中'],
  '低': ['Low', '低'],
  '大字': ['Large', '大'],
  '横排': ['Inline', '横並び'],
  '双行': ['Stacked', '2段'],
  '极简': ['Minimal', 'ミニマル'],

  /* ---------- 重置面板 ---------- */
  '配色、音量、变调、倍速、时间样式与位置、录制设置、显示开关、镜头全部回到初始状态': [
    'Palette, volume, pitch, speed, clock style & position, recording options, visibility toggles and camera all return to defaults',
    '配色・音量・移調・速度・時計スタイルと位置・録画設定・表示切替・カメラをすべて初期状態に戻します',
  ],
  '恢复默认设置': ['Restore defaults', '初期設定に戻す'],
  '再点一次确认': ['Click again to confirm', 'もう一度クリックで確定'],
  '本地保存的偏好也会清除': ['Saved preferences will also be cleared', '保存された設定も消去されます'],
  '已恢复默认设置': ['Defaults restored', '初期設定に戻しました'],

  /* ---------- 高潮面板 ---------- */
  '立即触发': ['Trigger now', '今すぐ発動'],
  '样式': ['Style', 'スタイル'],
  '自动': ['Auto', '自動'],
  '冲击波': ['Shockwave', '衝撃波'],
  '光柱': ['Beam', '光柱'],
  '压炸': ['Squash', '押し潰し'],
  '压缩': ['Squash', '圧縮'],
  '压弹': ['Compress & bounce', '圧縮バウンド'],
  '变色': ['Color', '変色'],
  '节拍': ['Beat', 'ビート'],
  '节拍触发': ['Beat trigger', 'ビートで発動'],
  '节拍动作': ['Beat action', 'ビートの動作'],
  '节拍间隔': ['Beat interval', 'ビート間隔'],
  '节拍渐变': ['Beat fade', 'ビートのフェード'],
  '渐变时长': ['Fade time', 'フェード時間'],
  '喷流光柱': ['Jet beam', 'ジェット光線'],
  '喷流方向': ['Jet direction', 'ジェット方向'],
  '变色周期': ['Color cycle', '変色サイクル'],
  '高潮+变色': ['Drop + color', 'サビ＋変色'],
  '横': ['Horizontal', '横'],
  '竖': ['Vertical', '縦'],
  '秒切': ['Instant', '即切替'],
  '渐变': ['Fade', 'フェード'],
  '切换方式': ['Switch', '切替方法'],
  '配色切换': ['Palette switch', '配色の切替'],
  '不限制': ['No limit', '制限なし'],
  '左右拖动调节节拍最小间隔（0 = 不限制），双击复位': ['Drag to set the minimum gap between beat actions (0 = no limit), double-click to reset', 'ドラッグでビート動作の最小間隔を調整（0 = 制限なし）、ダブルクリックで戻す'],
  '左右拖动调节自动变色的渐变时长（0 = 秒切），双击复位': ['Drag to set the auto-color fade time (0 = instant), double-click to reset', 'ドラッグで自動変色のフェード時間を調整（0 = 即切替）、ダブルクリックで戻す'],
  '左右拖动调节自动变色换色周期，双击复位': ['Drag to set the auto color cycle, double-click to reset', 'ドラッグで自動変色のサイクルを調整、ダブルクリックで戻す'],
  '重置节拍间隔': ['Reset beat interval', 'ビート間隔を戻す'],
  '重置节拍渐变': ['Reset beat fade', 'ビートのフェードを戻す'],
  '左上角小圆点 = 是否加入变色循环': ['Dot at top-left = include in the color cycle', '左上の小さな点＝変色サイクルに含める'],
  '左右拖动调节节拍变色的渐变时长（0 = 秒切），双击复位': ['Drag to set the beat color fade (0 = instant), double-click to reset', 'ドラッグでビート変色のフェード時間を調整（0 = 即切替）、ダブルクリックで戻す'],
  '重置渐变时长': ['Reset fade time', 'フェード時間を戻す'],
  '重置变色周期': ['Reset color cycle', '変色サイクルを戻す'],
  '归正变色': ['Recolor on right', '復帰時に色変更'],
  '可多选 · 选几个就一起放': ['Multi-select · chosen types fire together', '複数選択可 · 選んだ分だけ同時に'],
  '色散': ['Chromatic', '色収差'],
  'G 键随时触发一次': ['Press G to fire anytime', 'G キーでいつでも発動'],

  /* ---------- 功能说明（guide.js 的正文） ---------- */
  '快速开始': ['Quick start', 'クイックスタート'],
  '把音频拖进画面，或点「选择音频」；支持 mp3 / wav / flac / m4a / ogg，可多选。': [
    'Drop audio onto the scene, or click "Select audio" — mp3 / wav / flac / m4a / ogg, multiple files are fine.',
    '音声を画面にドロップ、または「音声を選択」。mp3 / wav / flac / m4a / ogg に対応、複数選択可。',
  ],
  '空格|播放 / 暂停；← → 前后 5 秒，Shift + 方向键切歌；H 隐藏界面，F 全屏。': [
    'Space|Play / pause; ← → jump 5s, Shift + arrows switch track; H hides the UI, F goes fullscreen.',
    'スペース|再生 / 一時停止。← → で 5 秒移動、Shift + 矢印で曲送り。H で UI 非表示、F で全画面。',
  ],
  'L|播放列表：拖动排序、双击改名、删除，下次打开自动恢复。': [
    'L|Playlist: drag to reorder, double-click to rename, remove tracks; restored next time you open it.',
    'L|プレイリスト：ドラッグで並べ替え、ダブルクリックで改名、削除。次回起動時に復元。',
  ],
  '底部控制条|音量最高 200%（超过自动限幅）、变调 ±12 半音、倍速 0.5–2×。': [
    'Bottom bar|Volume up to 200% (limited above 100%), pitch ±12 semitones, speed 0.5–2×.',
    '下部バー|音量は最大 200%（100% 超はリミッター）、移調 ±12 半音、速度 0.5–2×。',
  ],
  '自动判定高潮；按 G 或点「立即触发」可以立刻来一次。': [
    'Drops are detected automatically; press G or click "Trigger now" for one right away.',
    'サビは自動判定。G キーか「今すぐ発動」でいつでも1回。',
  ],
  '样式|随机 / 冲击波 / 光柱 / 压弹 / 色散，可多选：选一个只放这种，选多个一起放。': [
    'Style|Random / shockwave / beam / squash / chromatic. Multi-select: one checked plays only that, several play together.',
    'スタイル|ランダム / 衝撃波 / 光柱 / 圧縮バウンド / 色収差。複数選択可：1つならそれだけ、複数なら同時に。',
  ],
  '节拍高潮|只放你勾选的那种，不叠额外光效，也不会附带翻面。': [
    'Beat drop|Plays only the style(s) you checked — no extra layers, no world flip.',
    'ビートのサビ|チェックした種類だけ。追加の光効果や反転は付きません。',
  ],
  '喷流光柱|从中心喷出横跨屏幕的光，颜色跟当前配色走；方向可选横 / 竖 / 随机。': [
    'Jet beam|A beam bursts out of the core across the screen, coloured by the current palette; direction wide / tall / random.',
    'ジェット光線|中心から画面を横切る光を噴射。色は現在の配色に追従。向きは横 / 縦 / ランダム。',
  ],
  '光晕|默认关；打开后高潮中心多一层柔光。': [
    'Halo|Off by default; when on, the drop adds a soft glow around the core.',
    'ハロー|既定はオフ。オンにするとサビの中心に柔らかい光が加わります。',
  ],
  '翻转归正（B）|平面翻 180° 后所有柱子同时冲出，0.1 秒完成并秒切配色，随后用冲击环和余辉延长观感。': [
    'Flip back (B)|The floor turns 180°, then every bar rushes out at once — 0.1s, with an instant palette switch; a shock ring and afterglow stretch the feel to about a second.',
    '反転復帰（B）|平面が 180° 反転したあと全バーが同時に飛び出し、0.1 秒で完了して配色も即切替。衝撃リングと残光で余韻を約1秒に。',
  ],
  '8 个预设模板|拖动可换顺序，左下角数字对应主键盘 1–8。': [
    '8 presets|Drag to reorder; the number at the bottom-left maps to keys 1–8.',
    '8 個のプリセット|ドラッグで並べ替え。左下の数字がメイン配列の 1–8 に対応。',
  ],
  '左上角小圆点|模板和自定义配色都有：实心 = 加入变色循环，空心 = 不参与。': [
    'Dot at top-left|On presets and custom palettes alike: filled = in the colour cycle, hollow = excluded.',
    '左上の小さな点|プリセットにもマイ配色にも。塗りつぶし＝変色サイクルに参加、空＝不参加。',
  ],
  '8 个自定义槽位|点色块新建 → 默认调低 / 中 / 高三色，开「精细调色」可展开成五个色标 → 保存并启用；小键盘 1–8 直接启用。': [
    '8 custom slots|Click a swatch to create → low / mid / high by default, turn on fine tuning for five stops → save & apply; numpad 1–8 applies them directly.',
    '8 個のマイ配色|色をクリックして作成 → 既定は低 / 中 / 高の3色、「細かく調整」で5色に → 保存して適用。テンキー 1–8 で直接適用。',
  ],
  '加入变色循环|是总开关；参与 B 翻转只在循环内生效，没加入循环的配色按 B 也不会出现。': [
    'Include in cycle|Master switch; "use on B flip" only applies inside the cycle, so excluded palettes never show up on B.',
    '変色サイクルに含める|総スイッチ。B 反転で使うはサイクル内のみ有効で、外した配色は B でも出ません。',
  ],
  '自动变色|全局色相缓慢漂移 + 按「变色周期」渐变到下一套配色。': [
    'Auto colours|A slow global hue drift plus a cross-fade to the next palette every "colour cycle".',
    '自動変色|全体の色相がゆっくり漂い、「変色サイクル」ごとに次の配色へフェード。',
  ],
  '面板分四块|界面 / 自动变色 / 节拍 / 其他，高潮相关的开关都在高潮面板里。': [
    'Four groups|Interface / Auto colours / Beat / Other. Drop-related switches live in the Drop panel.',
    '4 つのグループ|インターフェース / 自動変色 / ビート / その他。サビ関連のスイッチはサビパネルに。',
  ],
  '时间与曲名|4 种样式，都可拖动，双击复位，↺ 一键回默认。': [
    'Clock & title|Four clock styles, both draggable, double-click to reset, ↺ for defaults.',
    '時計と曲名|時計は 4 スタイル。どちらもドラッグ可、ダブルクリックで戻す、↺ で既定位置に。',
  ],
  '球体缩放|关掉后中心球体不再随低频涨缩。': [
    'Core pulse|Turn it off and the centre sphere stops swelling with the bass.',
    'コアの脈動|オフにすると中心の球体が低域で膨らまなくなります。',
  ],
  '跟随灵敏度|0–800%，拖动调节。': [
    'Follow sensitivity|0–800%, drag to adjust.',
    '追従の感度|0–800%、ドラッグで調整。',
  ],
  '节拍触发|踩到鼓点变色 / 高潮 / 两者一起；节拍间隔 0 = 不限制。': [
    'Beat trigger|On each beat: colour / drop / both. Beat interval 0 = no limit.',
    'ビートで発動|拍に合わせて変色 / サビ / 両方。ビート間隔 0 は無制限。',
  ],
  '渐变时长与节拍渐变|自动变色 0–10 秒、节拍变色 0–6 秒，分开调；0 = 秒切。': [
    'Fade & beat fade|Auto colours 0–10s, beat colours 0–6s, tuned separately; 0 = instant.',
    'フェードとビートフェード|自動変色 0–10 秒、ビート変色 0–6 秒を別々に調整。0 は即切替。',
  ],
  '时长可拖动|录制帧率 30–300；高清在 2K 屏上输出 3840×2160。': [
    'Length|Draggable; record 30–300 fps; HD renders 3840×2160 on a 2K screen.',
    '長さ|ドラッグで変更。録画フレームレート 30–300。HD は 2K 画面で 3840×2160 を出力。',
  ],
  '声音|含声音（opus 48k）；WebCodecs 逐帧编码，失败会自动降档兜底。': [
    'Audio|Includes sound (opus 48k); WebCodecs encodes frame by frame and falls back automatically on failure.',
    '音声|音声付き（opus 48k）。WebCodecs でフレーム単位に符号化し、失敗時は自動で段階を下げます。',
  ],
  '录完|面板显示大小 / 分辨率 / 时长 / 帧率，点「保存文件」保存。': [
    'After recording|The panel shows size / resolution / length / fps — click "Save file".',
    '録画後|サイズ / 解像度 / 長さ / 実フレームレートを表示。「ファイルを保存」で保存。',
  ],

  '画面帧率': ['Render FPS', '描画フレームレート'],
  '高潮间隔': ['Drop interval', 'サビの間隔'],
  '重置画面帧率': ['Reset render FPS', 'フレームレートを戻す'],
  '重置高潮间隔': ['Reset drop interval', 'サビ間隔を戻す'],
  '渲染帧率上限，左右拖动调节（30–300），双击复位': [
    'Render frame-rate cap, drag to adjust (30–300), double-click to reset',
    '描画フレームレートの上限。ドラッグで調整（30–300）、ダブルクリックで戻す',
  ],
  '被动高潮之间至少隔多久，左右拖动调节，双击复位': [
    'Minimum gap between automatic drops, drag to adjust, double-click to reset',
    '自動サビの最小間隔。ドラッグで調整、ダブルクリックで戻す',
  ],
  '这个槽位还是空的，先在网页版里新建一套': [
    'This slot is empty — create one in the browser version first',
    'このスロットは空です。ブラウザ版で先に作成してください',
  ],
  '高潮间隔|被动高潮之间至少隔多久，6–45 秒拖动调节；调小更容易被音乐顶起来。': [
    'Drop interval|Minimum gap between automatic drops, 6–45s; smaller means the music triggers it more often.',
    'サビの間隔|自動サビの最小間隔。6–45 秒でドラッグ調整。短くすると音楽で発動しやすくなります。',
  ],
  '画面帧率|渲染帧率上限 30–300fps，拖动调节；显示器只有 60Hz 时拉到 300 也不会更快，只是不再设限。': [
    'Render FPS|Frame-rate cap 30–300fps. On a 60Hz screen 300 will not look faster — it just removes the cap.',
    '描画フレームレート|上限は 30–300fps。60Hz の画面では 300 にしても速くならず、制限が外れるだけです。',
  ],
  '按键触发': ['Key triggers', 'キー操作'],
  '音频响应中': ['Audio reactive', '音声に反応中'],
  '按键触发|关掉后所有快捷键失效；壁纸里收不到键盘时（要先点一下桌面让壁纸拿到焦点）可以整个关掉。': [
    'Key triggers|Turns every shortcut off. In wallpapers click the desktop first so the wallpaper gets focus; if keys never arrive, switch it off.',
    'キー操作|オフにすると全ショートカットが無効。壁紙では先にデスクトップをクリックしてフォーカスを移してください。',
  ],
  '节拍判定': ['Beat detection', 'ビート判定'],
  '节拍灵敏度': ['Beat sensitivity', 'ビート感度'],
  '通量': ['Flux', 'フラックス'],
  '能量': ['Energy', 'エネルギー'],
  '界面大小': ['UI size', 'UI サイズ'],
  '节拍判定|通量跟瞬态（默认，鼓点清晰时最准）；能量看低频块头（低频糊、鼓软时更稳，偶尔会漏）。': [
    'Beat detection|Flux follows transients (default, most accurate on clear drums); Energy watches the low-end body (steadier on mushy mixes, may miss a soft hit).',
    'ビート判定|フラックスは瞬態を追う（既定、ドラムが明瞭なとき最も正確）。エネルギーは低域の塊を見る（低域が濁った曲で安定、弱い打撃は落とすことがある）。',
  ],
  '节拍灵敏度|低 / 中 / 高三档，两套判定都吃这个；越高越容易触发，也越容易被碎响带跑。': [
    'Beat sensitivity|Low / mid / high, shared by both detectors; higher triggers more easily and is easier to fool by noise.',
    'ビート感度|低 / 中 / 高の3段。両方の判定に効きます。高いほど発動しやすい反面、ノイズにも反応しやすくなります。',
  ],
  '镜头距离': ['Camera distance', 'カメラ距離'],
  '广角视野': ['Field of view', '画角'],
  '强度': ['Intensity', '強さ'],
  '泛光': ['Bloom', 'ブルーム'],
  '自动运镜': ['Auto camera', '自動カメラ'],
  '分层光环': ['Layered rings', 'レイヤーリング'],
  '瀑布残影': ['Waterfall trails', '残像'],
  '鼠标拖拽': ['Drag to orbit', 'ドラッグで回転'],
  '鼠标跟随': ['Mouse follow', 'マウス追従'],
  '显示': ['Display', '表示'],
  '画面': ['Visuals', '画面'],
  '位置已复位': ['Position reset', '位置を戻しました'],
  '没有可切换的配色': ['No other palette to switch to', '切り替えられる配色がありません'],
  '循环里只有这一套配色': ['Only one palette is in the cycle', 'サイクルに配色が1つしかありません'],
  '壁纸里键盘要先点一下桌面；收不到就关掉它，用上面的动作按钮': [
    'In wallpapers click the desktop first so keys reach the page; if they never arrive, turn this off and use the buttons above.',
    '壁紙では先にデスクトップをクリックしてフォーカスを移してください。届かない場合はオフにして上のボタンを使ってください。',
  ],
  /* ---------- 壁纸模式设置面板 ---------- */
  '壁纸设置': ['Wallpaper settings', '壁紙の設定'],
  '设置在壁纸里点一下就会保存，下次开还是这样': [
    'Anything you click here is saved right away and stays that way next time.',
    'ここで変えた設定はその場で保存され、次回も同じ状態になります。',
  ],
  '下一套配色': ['Next palette', '次の配色'],
  /* ---------- 调色面板 ---------- */
  '模板': ['Presets', 'プリセット'],
  '我的配色': ['My palettes', 'マイ配色'],
  '取消': ['Cancel', 'キャンセル'],
  '低音': ['Low', '低音'],
  '中音': ['Mid', '中音'],
  '高音': ['High', '高音'],
  '保存并启用': ['Save & apply', '保存して適用'],
  '点色块新建配色，保存后可一键启用': ['Click a swatch to build a palette, then apply it anytime', 'スウォッチを押して作成、保存後ワンクリックで適用'],
  '恢复预设配色': ['Back to preset colors', 'プリセット配色に戻す'],
  '新建 · 配色 {n}': ['New · palette {n}', '新規 · 配色 {n}'],
  '编辑 · 配色 {n}': ['Edit · palette {n}', '編集 · 配色 {n}'],
  '配色 {n} 编辑中 · 保存后写入该槽位并立即启用': [
    'Editing palette {n} · saving writes it to this slot and applies it',
    '配色 {n} を編集中 · 保存するとこのスロットに書き込み、すぐ適用します',
  ],
  '已启用 · 配色 {n}': ['Applied · palette {n}', '適用しました · 配色 {n}'],
  '已保存 · 配色 {n}（已启用）': ['Saved · palette {n} (applied)', '保存しました · 配色 {n}（適用済み）'],
  '自定义': ['Custom', 'カスタム'],

  /* ---------- 空状态 / 列表 ---------- */
  '把音乐拖进画面': ['Drop your music here', '音楽をここにドロップ'],
  '或': ['or', 'または'],
  '点这里选择文件': ['click to choose a file', 'クリックしてファイル選択'],
  '支持多选 · mp3 / wav / flac / m4a / ogg · 也可以按 L 看列表': [
    'Multiple files · mp3 / wav / flac / m4a / ogg · press L for the playlist',
    '複数選択可 · mp3 / wav / flac / m4a / ogg · L でプレイリスト',
  ],
  '选择': ['Browse', '選択'],
  '播放列表': ['Playlist', 'プレイリスト'],
  '清空': ['Clear', 'クリア'],
  '顺序': ['In order', '順番'],
  '单曲': ['Repeat one', '1曲リピート'],
  '随机': ['Shuffle', 'シャッフル'],
  '还没有曲目 · 拖入音频文件开始': ['No tracks yet · drop an audio file to begin', '曲がありません · 音声をドロップしてください'],
  '本地播放 · {a}/{b}': ['Local · {a}/{b}', 'ローカル · {a}/{b}'],
  '本地音频': ['Local audio', 'ローカル音声'],
  '麦克风输入': ['Microphone', 'マイク入力'],
  '实时采集': ['Live input', 'リアルタイム入力'],
  '系统音频': ['System audio', 'システム音声'],
  '演示模式': ['Demo mode', 'デモモード'],
  '拖入音频文件开始': ['Drop an audio file to start', '音声ファイルをドロップ'],
  '等待系统播放': ['Waiting for playback', '再生待ち'],
  '壁纸引擎 · 音频响应已开启': ['Wallpaper Engine · audio reactive', 'Wallpaper Engine · 音声連動'],
  '松开以载入音频': ['Release to load audio', '離して読み込み'],
  '从列表移除': ['Remove from list', 'リストから削除'],
  '重命名': ['Rename', '名前を変更'],

  /* ---------- 录制 ---------- */
  '录制时长': ['Length', '録画時間'],
  '录制帧率': ['Record fps', '録画フレームレート'],
  '录制帧率 30–300，左右拖动调节，双击复位': [
    'Recording frame rate 30–300, drag to adjust, double-click to reset',
    '録画フレームレート 30–300、ドラッグで調整、ダブルクリックで戻す',
  ],
  '重置录制帧率': ['Reset recording frame rate', '録画フレームレートを戻す'],
  '音乐': ['Music', '音楽'],
  '壁纸音乐': ['Wallpaper music', '壁紙の音楽'],
  '壁纸音乐已关闭': ['Wallpaper music is off', '壁紙の音楽はオフ'],
  '试听曲目': ['Sample track', '試聴曲'],
  '播放 / 暂停试听': ['Play / pause the sample', '試聴の再生 / 一時停止'],
  '切换内置曲': ['Switch built-in track', '内蔵曲を切り替え'],
  '收起 / 展开': ['Collapse / expand', '折りたたむ / 展開'],
  '试听音量': ['Sample volume', '試聴音量'],
  '操作引导': ['Quick tip', '操作ガイド'],
  '左右拖动调节试听音量，双击复位': [
    'Drag to adjust the sample volume, double-click to reset',
    'ドラッグで試聴音量を調整、ダブルクリックで戻す',
  ],
  '重置试听音量': ['Reset sample volume', '試聴音量を戻す'],
  '再看一次左下角齿轮的提示': [
    'Show the bottom-left gear tip again',
    '左下の歯車のヒントをもう一度表示',
  ],
  '自定义歌曲': ['Custom song', 'カスタム曲'],
  '自定义歌曲：{name}（在 WE 属性里更换或清空）': [
    'Custom song: {name} (change or clear it in the Wallpaper Engine properties)',
    'カスタム曲: {name}（Wallpaper Engine のプロパティで変更・解除）',
  ],
  '曲目': ['Track', '曲'],
  '播放试听': ['Play sample', '試聴する'],
  '暂停试听': ['Pause sample', '試聴を止める'],
  '播放模式': ['Play mode', '再生モード'],
  '定位文件': ['Locate file', 'ファイルの場所'],
  '另存为': ['Save as', '名前を付けて保存'],
  '自动（跟随系统）': ['Auto (follow system)', '自動（システム音声に追従）'],
  '只用内置曲': ['Built-in only', '内蔵曲のみ'],
  '内置曲': ['Built-in track', '内蔵曲'],
  '内置曲已关闭': ['Built-in track off', '内蔵曲はオフ'],
  '试听中 · {name} · {t}': ['Playing · {name} · {t}', '試聴中 · {name} · {t}'],
  '未播放 · {name}': ['Idle · {name}', '停止中 · {name}'],
  '没找到内置曲目（单文件版没有 audio 目录）': [
    'No built-in track (the single-file build has no audio folder)',
    '内蔵曲が見つかりません（単一ファイル版には audio フォルダがありません）',
  ],
  '浏览器拦了自动播放，点一下画面或按任意键即可开始': [
    'Autoplay was blocked — click the wallpaper or press any key',
    '自動再生がブロックされました。画面をクリックするかキーを押してください',
  ],
  '已请求保存 · {name}': ['Save requested · {name}', '保存を要求しました · {name}'],
  '包内位置': ['Path in package', 'パッケージ内の場所'],
  '创意工坊目录：431960/<物品ID>/audio/': [
    'Workshop path: 431960/<item ID>/audio/',
    'ワークショップ内: 431960/<アイテムID>/audio/',
  ],
  '鼠标移到左下角，点齿轮打开设置': [
    'Move the mouse to the bottom-left, click the gear for settings',
    'マウスを左下へ移動し、歯車をクリックして設定を開きます',
  ],
  '音乐 / 配色 / 画质 / 录制都在里面': [
    'Music, palette, quality and recording are all in there',
    '音楽・配色・画質・録画はすべてここに',
  ],
  '内置试听曲|壁纸里系统没声音时自动播放包内的合成循环，系统一出声就让位；也可以固定只放内置曲。': [
    'Built-in track|When the system is silent the wallpaper plays its own synth loop; it steps aside as soon as system audio starts. You can also pin it to built-in only.',
    '内蔵試聴曲|システム音声が無いときは同梱のシンセループを再生し、音声が鳴ると譲ります。「内蔵曲のみ」にも固定できます。',
  ],
  '定位与另存|「音乐 → 定位文件」显示曲目在包里的位置；「另存为」把 ogg 存到下载目录。': [
    'Locate & save|“Music → Locate file” shows where the track sits inside the package; “Save as” copies the ogg to your downloads.',
    '場所と保存|「音楽 → ファイルの場所」でパッケージ内の位置を表示、「名前を付けて保存」で ogg をダウンロードできます。',
  ],
  '录制帧率|30–300 拖动可调，但它只是上限：实际帧率由「画面帧率」和 WE 自己的帧率上限决定（WE 默认 30，去 设置 → 性能 里调高）。': [
    'Record fps|30–300 is only a ceiling: the real rate follows “Render fps” and Wallpaper Engine’s own FPS limit (30 by default — raise it in Settings → Performance).',
    '録画フレームレート|30–300 は上限のみ。実際のレートは「画面フレームレート」と Wallpaper Engine 側の上限（既定 30、設定 → パフォーマンス で変更）で決まります。',
  ],
  '高清画面': ['HD canvas', '高画質'],
  '录制声音': ['Include audio', '音声を含める'],
  '开始录制': ['Start recording', '録画開始'],
  '停止录制': ['Stop recording', '録画停止'],
  '正在保存…': ['Saving…', '保存中…'],
  '保存文件': ['Save file', 'ファイル保存'],
  '打开': ['Open', '開く'],
  'WebCodecs · 含声音 · 存到下载目录': ['WebCodecs · with audio · saves to Downloads', 'WebCodecs · 音声あり · ダウンロードへ保存'],
  'WebCodecs · 无声音 · 存到下载目录': ['WebCodecs · silent · saves to Downloads', 'WebCodecs · 音声なし · ダウンロードへ保存'],
  '录制中 {t}s / {total}s · {n} 帧': ['Recording {t}s / {total}s · {n} frames', '録画中 {t}s / {total}s · {n} フレーム'],
  '没弹出下载？点「保存文件」。默认落在浏览器下载目录（下载 / Downloads）': [
    'No download? Click “Save file”. Files land in your browser download folder',
    'ダウンロードされない場合は「ファイル保存」を。保存先はブラウザのダウンロード先です',
  ],
  '当前在预览窗内，下载常被拦截 —— 用「打开」在新标签页另存，或直接在浏览器里打开 index.html 再录': [
    'You are inside a preview pane where downloads are often blocked — use “Open” and save from the new tab, or open index.html directly in a browser',
    'プレビュー枠内ではダウンロードが遮断されることがあります。「開く」で新しいタブから保存するか、ブラウザで index.html を開いてください',
  ],
  '已请求下载 · {name}': ['Download requested · {name}', 'ダウンロードを要求しました · {name}'],
  '浏览器拦截了新窗口，请改用「保存文件」': ['The browser blocked the new window, use “Save file” instead', '新しいウィンドウが遮断されました。「ファイル保存」をお使いください'],
  '没有录到画面': ['Nothing was captured', '映像が取得できませんでした'],
  '喷流渐变|光柱贴着核心的一段偏白热，喷到两端收成当前配色，还带两道往外跑的流光。': [
    'Jet gradient|White-hot near the core, fading into the palette color at both ends, with two streaks running outward.',
    'ジェットのグラデーション|核心側は白熱、両端は現在の配色に変わり、外へ流れる光の帯が2本走ります。',
  ],
  '配色切换|「下一套配色」可选渐变或秒切；渐变时长沿用上面那个滑杆。': [
    'Switch mode|“Next palette” can fade or cut instantly; the fade time is the slider above.',
    '切替方法|「次の配色」はフェードか即切替を選べます。フェード時間は上のスライダーを使います。',
  ],
  '壁纸里录制|鼠标移到左下角齿轮 → 录制组：选时长、点「开始录制」，录完点「保存文件」；壁纸宿主只给频谱不给音频，所以只录画面。': [
    'Recording in wallpaper|Hover the gear at the bottom-left → Record group: pick a length, hit Start, then Save file. Wallpaper Engine feeds only spectrum, not audio, so clips are silent.',
    '壁紙での録画|左下の歯車 → 録画グループ：長さを選び「録画開始」、終わったら「ファイル保存」。壁紙はスペクトルのみで音声は渡らないため、映像だけになります。',
  ],
  '已录好 · {meta}': ['Recorded · {meta}', '録画済み · {meta}'],
  '还没录': ['Nothing recorded yet', 'まだ録画がありません'],
  '点「开始录制」录一段': ['Tap Start to record a clip', '「録画開始」で短い動画を撮れます'],
  '点「开始录制」录一段（壁纸里没有声音）': [
    'Tap Start to record a clip (video only in wallpaper)',
    '「録画開始」で撮れます（壁紙では映像のみ）',
  ],
  '编码器没有响应，正在降低分辨率重试': [
    'The encoder is not responding — retrying at a lower resolution',
    'エンコーダが応答しません — 解像度を下げて再試行します',
  ],
  '编码器没有输出画面，正在降低分辨率重试': [
    'The encoder produced no frames — retrying at a lower resolution',
    'エンコーダが映像を出力しません — 解像度を下げて再試行します',
  ],
  '这台机器的高清编码不可用，正在降低分辨率重试': [
    'HD encoding is unavailable here — retrying at a lower resolution',
    'この環境では高画質エンコードが使えません — 解像度を下げて再試行します',
  ],
  '编码器没有输出画面，已切到兼容模式，请重新录一次': [
    'The encoder produced no frames — switched to compatibility mode, please record again',
    'エンコーダが映像を出力しませんでした — 互換モードに切り替えました。もう一度録画してください',
  ],
  '编码器没出画面，已自动切到兼容模式重录': [
    'The encoder produced no frames — switching to compatibility mode and recording again',
    'エンコーダが映像を出力しないため、互換モードで録り直します',
  ],
  '这台机器编码不出画面，录制已停止': [
    'This machine cannot encode video, recording stopped',
    'この環境では映像をエンコードできないため、録画を停止しました',
  ],
  '这台机器的硬件编码不可用，已改用兼容模式录制': [
    'Hardware encoding is unavailable here, switched to compatibility mode',
    'この環境ではハードウェアエンコードが使えないため、互換モードで録画します',
  ],
  '没有采集到画面，请用 Chrome / Edge 直接打开 index.html 再录': [
    'No frames were captured — open index.html directly in Chrome or Edge and try again',
    '映像を取得できませんでした。Chrome / Edge で index.html を直接開いて録画してください',
  ],
  '兼容模式': ['Compatibility mode', '互換モード'],
  '兼容模式没采到画面，改用低延迟编码重录': [
    'Compatibility mode captured nothing — retrying with low-latency encoding',
    '互換モードで映像が取れないため、低遅延エンコードで録り直します',
  ],
  '录制中 · {w}×{h} · {mbps}Mbps': ['Recording · {w}×{h} · {mbps}Mbps', '録画中 · {w}×{h} · {mbps}Mbps'],
  '录制完成 · {mb}MB —— 没看到下载就点「保存文件」': ['Recorded {mb}MB — click “Save file” if no download appeared', '録画完了 {mb}MB — ダウンロードが無い場合は「ファイル保存」'],
  '录制完成 —— 没看到下载就点「保存文件」': ['Recording finished — click “Save file” if no download appeared', '録画完了 — ダウンロードが無い場合は「ファイル保存」'],
  '录制中 · {w}×{h} · {mbps}Mbps · 含声音': ['Recording · {w}×{h} · {mbps}Mbps · with audio', '録画中 · {w}×{h} · {mbps}Mbps · 音声あり'],
  '录制中 · {w}×{h} · {mbps}Mbps · 无声音': ['Recording · {w}×{h} · {mbps}Mbps · silent', '録画中 · {w}×{h} · {mbps}Mbps · 音声なし'],
  '当前浏览器不支持录制': ['This browser cannot record', 'このブラウザは録画に対応していません'],
  '无法捕获画面': ['Could not capture the canvas', '画面を取得できません'],
  '录制初始化失败': ['Recording failed to start', '録画の初期化に失敗しました'],
  '录制出错，已停止': ['Recording error, stopped', '録画エラーで停止しました'],
  '录制中（兼容模式）': ['Recording (compatibility mode)', '録画中（互換モード）'],
  '{n} 秒': ['{n}s', '{n}秒'],
  '{n}MB · {w}×{h} · {t}s · {fps}fps': ['{n}MB · {w}×{h} · {t}s · {fps}fps', '{n}MB · {w}×{h} · {t}s · {fps}fps'],
  '没有可播放的音频文件': ['No playable audio file', '再生できる音声ファイルがありません'],
  '无法读取该音频文件': ['Could not read that audio file', '音声ファイルを読み込めません'],
  '已加入 {n} 首': ['{n} tracks added', '{n}曲を追加しました'],
  '已载入 · {name}': ['Loaded · {name}', '読み込み完了 · {name}'],
  '播放列表已清空': ['Playlist cleared', 'プレイリストを空にしました'],
  '已恢复播放列表 · {n} 首': ['Playlist restored · {n} tracks', 'プレイリストを復元しました · {n}曲'],
  '播放模式 · {mode}': ['Play mode · {mode}', '再生モード · {mode}'],

  /* ---------- 其他 toast ---------- */
  '当前环境不支持 WebGL': ['WebGL is not available here', 'この環境では WebGL を利用できません'],
  '鼠标跟随已开启': ['Mouse follow on', 'マウス追従オン'],
  '鼠标跟随已关闭': ['Mouse follow off', 'マウス追従オフ'],
  '时间样式 · {name}': ['Clock style · {name}', '時計スタイル · {name}'],
  '时钟已复位': ['Clock position reset', '時計の位置を戻しました'],
  '配色 · {name}': ['Palette · {name}', '配色 · {name}'],
  '配色 · 自定义': ['Palette · custom', '配色 · カスタム'],
  '界面已隐藏 · 按 H 恢复': ['UI hidden · press H to show', 'UI を隠しました · H で表示'],
  '壁纸模式由系统播放器控制': ['Playback is controlled by the system player', '再生はシステムプレーヤーが制御します'],
  '先载入一个音频文件': ['Load an audio file first', '先に音声ファイルを読み込んでください'],
  '麦克风已连接': ['Microphone connected', 'マイクに接続しました'],
  '麦克风不可用': ['Microphone unavailable', 'マイクを利用できません'],
  '画质 · {name}': ['Quality · {name}', '画質 · {name}'],
  '高潮样式 · {name}': ['Drop style · {name}', 'サビ演出 · {name}'],
  '视角自动旋转已开': ['Auto orbit on', '自動回転オン'],
  '视角自动旋转已关': ['Auto orbit off', '自動回転オフ'],
  '已恢复预设配色': ['Back to preset colors', 'プリセット配色に戻しました'],
  '镜头已复位': ['Camera reset', 'カメラを戻しました'],
  '渲染上下文丢失，请刷新': ['Render context lost, please reload', '描画コンテキストが失われました。再読み込みしてください'],
  '界面显示': ['UI shown', 'UI を表示'],
  '录制完成': ['Recording finished', '録画完了'],

  /* ---------- 快捷键表 ---------- */
  '快捷键': ['Shortcuts', 'ショートカット'],
  '画面': ['Visuals', '画面'],
  '镜头': ['Camera', 'カメラ'],
  '其他': ['Other', 'その他'],
  '播放 / 暂停': ['Play / pause', '再生 / 一時停止'],
  '快退 / 快进 5 秒': ['Seek −5s / +5s', '5秒戻す / 送る'],
  '上一首 / 下一首': ['Previous / next track', '前の曲 / 次の曲'],
  '配色模板': ['Palette presets', '配色プリセット'],
  '显示 / 隐藏界面': ['Show / hide UI', 'UI の表示切替'],
  '时间开关': ['Toggle clock', '時計の切替'],
  '曲名开关': ['Toggle track info', '曲名の切替'],
  '高潮特效开关': ['Toggle drop FX', 'サビ演出の切替'],
  '旋转视角': ['Orbit view', '視点回転'],
  '推拉镜头': ['Dolly camera', 'ズーム'],
  '广角': ['Wide angle', '広角'],
  '镜头复位': ['Reset camera', 'カメラを戻す'],
  '手动高潮': ['Trigger a drop', 'サビを発動'],
  '翻转画面': ['Flip view', '画面を反転'],
  '翻转归正': ['Flip & right', '反転して復帰'],
  '功能说明': ['Guide', '機能説明'],
  '关闭': ['Close', '閉じる'],
  'G 高潮 · B 翻转归正': ['G drop · B flip & right', 'G サビ · B 反転復帰'],
  '画面翻转': ['View flipped', '画面を反転しました'],
  '全屏': ['Fullscreen', '全画面'],
  '收放工具栏': ['Collapse toolbar', 'ツールバー開閉'],
  '移动时钟': ['Move clock', '時計を移動'],
  '打开 / 关闭本表': ['Toggle this sheet', 'この一覧の開閉'],
  '关闭所有面板': ['Close all panels', 'すべてのパネルを閉じる'],
  '拖动': ['Drag', 'ドラッグ'],
  '滚轮': ['Wheel', 'ホイール'],
  'Shift 滚轮': ['Shift + wheel', 'Shift + ホイール'],
  '拖动时间': ['Drag clock', '時計をドラッグ'],
  /* ---------- 主题名 / 杂项 ---------- */
  '冷蓝': ['Arctic', 'アークティック'],
  '品红': ['Magenta', 'マゼンタ'],
  '琥珀': ['Amber', 'アンバー'],
  '翡翠': ['Emerald', 'エメラルド'],
  '紫罗兰': ['Violet', 'バイオレット'],
  '珊瑚': ['Coral', 'コーラル'],
  '极光': ['Aurora', 'オーロラ'],
  '墨白': ['Mono', 'モノ'],
  '含声音': ['with audio', '音声あり'],
  '无声音': ['silent', '音声なし'],
  '存到下载目录': ['saves to Downloads', 'ダウンロードへ保存'],
  '左右拖动调节时长，双击复位': ['Drag to set length, double-click to reset', 'ドラッグで長さ変更、ダブルクリックで戻す'],
  '收起 / 展开工具栏': ['Collapse toolbar', 'ツールバー開閉'],
  '新建 / 启用': ['Create / apply', '作成 / 適用'],
  '点色块新建配色 · 小键盘 1–8 直接启用': ['Click a swatch to create · Numpad 1–8 applies slots', '色をクリックして作成 · テンキー 1–8 で適用'],
  '空格': ['Space', 'スペース'],
  '倍速': ['Speed', '速度'],
  '音量 −1% / +1%': ['Volume −1% / +1%', '音量 −1% / +1%'],
  '上一套 / 下一套配色': ['Previous / next palette', '前 / 次の配色'],
  '变调 −0.1 / +0.1': ['Pitch −0.1 / +0.1', '移調 −0.1 / +0.1'],
  '切换语言': ['Switch language', '言語切替'],
  '时间 / 曲名开关': ['Clock / track info', '時計 / 曲名の切替'],
  '高潮特效 / 时间样式': ['Drop FX / clock style', 'サビ演出 / 時計スタイル'],
  '我的配色 {n}': ['My palette {n}', 'マイ配色 {n}'],
  '点击选择音频文件': ['Click to choose an audio file', 'クリックして音声ファイルを選択'],
  '未知曲目': ['Unknown track', '不明な曲'],
};


let current = 'zh';

/* ---------- 繁體中文 ----------
 * 繁體不另写一份词条：中文原文即键，直接做「字形转换 + 少量地区词」。
 * 好处是以后加/改中文文案，繁體自动跟上，永远不会漏翻、不会两版文案跑偏。
 * 转换顺序很关键：先整词替换（录制→錄製、设置→設定），再逐字替换，
 * 否则「录制」会被拆成「錄制」，「鼠标」也变不成「滑鼠」。
 */

const HANT_WORDS = [
  ['录制', '錄製'],
  ['设置', '設定'],
  ['默认', '預設'],
  ['界面', '介面'],
  ['鼠标', '滑鼠'],
  ['支持', '支援'],
  ['保存', '儲存'],
  ['标签页', '分頁'],
  ['播放列表', '播放清單'],
  ['列表', '清單'],
];

// 两字一组：简体在前，繁体在后
const HANT_PAIRS = '与與丢丟两兩个個为為么麼义義乐樂习習于於从從会會体體偿償兰蘭关關内內写寫冲衝几幾击擊则則删刪动動单單占佔压壓双雙发發变變叠疊号號后後听聽启啟响響块塊墙牆声聲处處复復头頭实實宽寬对對帧幀帮幫并並广廣应應开開弹彈当當录錄态態惯慣懒懶护護拦攔择擇损損换換据據攒攢数數断斷无無时時显顯暂暫机機杂雜条條来來极極构構标標栏欄样樣档檔横橫没沒浏瀏滚滾满滿点點状狀环環现現画畫盘盤着著码碼确確离離种種简簡类類红紅纵縱纸紙线線组組经經结結绕繞给給统統续續维維缀綴缓緩编編罗羅节節获獲蓝藍补補见見视視览覽触觸计計认認让讓设設译譯试試话話该該语語误誤请請读讀调調败敗质質赋賦轨軌转轉轮輪轴軸轻輕载載辑輯输輸过過还還这這进進连連选選采採里裡钟鐘钮鈕锁鎖错錯键鍵镜鏡长長闭閉闲閒间間随隨隐隱静靜页頁项項顺順须須预預频頻题題额額风風馈饋麦麥松鬆弹彈';

export const HANT_MAP = (() => {
  const map = Object.create(null);
  for (let i = 0; i + 1 < HANT_PAIRS.length; i += 2) map[HANT_PAIRS[i]] = HANT_PAIRS[i + 1];
  return map;
})();

export function toHant(text) {
  if (!text) return text;
  let out = text;
  for (const [from, to] of HANT_WORDS) {
    if (out.indexOf(from) >= 0) out = out.split(from).join(to);
  }
  let res = '';
  for (const ch of out) res += HANT_MAP[ch] || ch;
  return res;
}

const WEEK = {
  zh: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'],
  'zh-Hant': ['週日', '週一', '週二', '週三', '週四', '週五', '週六'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  ja: ['日', '月', '火', '水', '木', '金', '土'],
  ko: ['일', '월', '화', '수', '목', '금', '토'],
  ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
};

const MONTH_RU = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 时钟日期行：各语言各自的习惯写法，不用 Intl 是为了避免各平台格式漂移 */
export function formatDate(d = new Date()) {
  const w = (WEEK[current] || WEEK.zh)[d.getDay()];
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  if (current === 'en') return w + ' · ' + MONTH_EN[d.getMonth()] + ' ' + d.getDate() + ', ' + y;
  if (current === 'ja') return y + '.' + mo + '.' + da + '（' + w + '）';
  if (current === 'ko') return y + '.' + mo + '.' + da + ' (' + w + ')';
  if (current === 'ru') return d.getDate() + ' ' + MONTH_RU[d.getMonth()] + ' ' + y + ', ' + w;
  if (current === 'zh-Hant') return y + '.' + mo + '.' + da + '　' + w;
  return y + '.' + mo + '.' + da + '　' + w;
}

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function format(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
}

export function t(zh, vars) {
  if (current === 'zh') return format(zh, vars);
  if (current === 'zh-Hant') return format(toHant(zh), vars);
  if (current === 'ko') return format(KO[zh] || TABLE[zh]?.[0] || zh, vars);
  if (current === 'ru') return format(RU[zh] || TABLE[zh]?.[0] || zh, vars);
  const entry = TABLE[zh];
  if (!entry) return format(zh, vars);
  const text = current === 'en' ? entry[0] : entry[1];
  return format(text, vars);
}

export function getLang() {
  return current;
}

/** 只看语言前缀，用于 <html lang> 与格式化 */
export function langLabel(code) {
  const item = LANGS.find((l) => l.code === code);
  return item ? item.label : LANGS[0].label;
}

export function nextLang(code) {
  const i = LANGS.findIndex((l) => l.code === (code || current));
  return LANGS[(i + 1) % LANGS.length].code;
}

/** 把页面里所有 data-i18n / data-i18n-title 的节点刷成当前语言 */
export function localizeDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const text = t(el.dataset.i18n);
    if (!el.children.length) {
      el.textContent = text;
      return;
    }
    // 元素里还有子节点（比如 label 里裹着 input）时，只改它自己的文本节点，
    // 用 textContent 会把 input 一起抹掉——这个坑已经踩过一次
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.nodeValue.trim()) {
        node.nodeValue = text;
        return;
      }
    }
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.documentElement.lang = current === 'zh' ? 'zh-CN' : current;
  document.documentElement.dataset.lang = current;
}

export function setLang(code, { persist = true } = {}) {
  current = LANGS.some((l) => l.code === code) ? code : 'zh';
  if (persist) {
    try { localStorage.setItem('spectrum-ring-lang', current); } catch (err) { /* noop */ }
  }
  localizeDom();
  return current;
}

export function initLang() {
  let saved = 'zh';
  try { saved = localStorage.getItem('spectrum-ring-lang') || 'zh'; } catch (err) { /* noop */ }
  return setLang(saved, { persist: false });
}

export { TABLE };

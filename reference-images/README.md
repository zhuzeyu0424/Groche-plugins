# 锁脸多图参考 0.7.1

[安装或更新](https://raw.githubusercontent.com/zhuzeyu0424/Groche-plugins/main/reference-images/plugin.json?v=0.7.1)

私聊和群聊按本轮画面里的**出镜人物**挑选参考。你可以直接说「拍他们」。聊天模型会结合前文，在原来的图片指令里指明出镜人物。重绘旧图时，会优先按你这次编辑后的画面匹配。如果画面和前文都无法确认是谁，生图会按场景描述继续，跳过无法确认的人物参考。

例如，Ghost 在镜头外给 Soap 和 Gaz 拍照时，生成记录应显示 Soap 和 Gaz 的参考。已启用的多图参考优先使用，也可使用角色已启用的原生锁脸图。一张图支持分别使用最多四位出镜人物的参考。「生成记录」可以核对本次实际提交的参考图和提示词。

内置拍法仍在「锁脸 → 多图参考 → 线上拍法」，可选手机随手拍、前置近拍、暗处闪光、旁人抓拍或原样。原有参考图、造型预设和保存方式继续使用。

本版通过隔离 WebKit 测试，用模拟生图接口检查参考图选择与参数。实际人物相似度取决于绘图模型。

[0.7.0 固定安装链接](https://raw.githubusercontent.com/zhuzeyu0424/Groche-plugins/main/reference-images/releases/0.7.0/plugin.json)

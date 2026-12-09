# 锁脸多图参考 0.7.3

[安装或更新](https://raw.githubusercontent.com/zhuzeyu0424/Groche-plugins/main/reference-images/plugin.json?v=0.7.3)

关闭 Roche 的原生锁脸后仍可生图。选择「多图参考 → 人物表现 → 只参考长相」并保存后，支持的生图接口仍可接收这个人物已保存的外貌参考。其他人物表现模式下，关闭原生锁脸的人物按场景文字生成。多人物场景会继续使用其他出镜人物可用的参考。

目前支持在已适配的 GPT Image 兼容接口上，把文字生图请求转换为带参考图的请求。遇到未适配的接口时，确认原生锁脸关闭的文字请求可按原场景继续，生成记录会显示本次使用的参考情况。

原生锁脸开启时，插件仍会核对绑定和本轮出镜人物。0.7.3 通过隔离测试验证了普通生图、外貌参考和双人场景的请求，真实出图效果以所用模型为准。

[0.7.2 固定安装链接](https://raw.githubusercontent.com/zhuzeyu0424/Groche-plugins/main/reference-images/releases/0.7.2/plugin.json)

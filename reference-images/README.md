# 锁脸多图参考 0.7.12

[安装或更新](https://raw.githubusercontent.com/zhuzeyu0424/Groche-plugins/main/reference-images/plugin.json?v=0.7.12)

默认沿用生图接口的返回格式，不再自动追加 response_format。收到图片链接后仍会尝试下载并交给 Roche 保存。之前手动选择的保存方式会保留。若接口提示不支持 response_format，可在「管理人物与画风参考 → 接口兼容设置 → 生成图片保存方式」选择「沿用接口返回格式」。

线上明确为无人场景的请求使用精简拍法，保留原场景和拍摄视角。人物参考选择和线下拍法不变。

遇到 HTTP 400 或 422 时，「生成记录」优先显示可识别的报错字段或原因。记录不保存接口返回的原始报错内容。插件不会自动重发生图请求。

[0.7.11 固定安装链接](https://raw.githubusercontent.com/zhuzeyu0424/Groche-plugins/main/reference-images/releases/0.7.11/plugin.json)

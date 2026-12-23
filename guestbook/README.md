# 糖瓷碗留言处

访客在 GitHub Issues 提交留言。站内只展示 [messages.json](messages.json) 中已经审核的内容。

1. 打开[待审留言](https://github.com/ElomGC/jiawanfan/issues?q=is%3Aissue%20is%3Aopen%20%22%5B%E7%95%99%E8%A8%80%5D%22)。关闭垃圾投稿，必要时用 GitHub 的隐藏或举报功能。
2. 审核通过后，在 [GitHub 编辑留言](https://github.com/ElomGC/jiawanfan/edit/main/guestbook/messages.json)，按这个格式添加一行。id 的数字使用 Issue 编号，time 使用原投稿时间。条目之间用逗号分隔，文本中的换行写成 `\n`。
3. 提交改动后关闭该 Issue。要撤下站内留言，删除对应条目并提交。

```json
{"id":"gh-123","name":"访客","text":"嘉晚饭！","time":"2026-12-23T20:30:00+08:00","source":"本站"}
```

最初迁移了镜像第 1、4、5、6 页和 Tovery 第 1 页公开可读的内容，排除了 2 条垃圾留言。镜像第 2、3 页在迁移时返回 404。头像和图片使用来源站公开资源，失效头像会显示昵称首字。

镜像里只剩问号的表情已换成随机表情，原有表情图片优先显示。

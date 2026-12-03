# 雾图 · FOGGY

在本机为图片添加柔化模糊与马赛克。支持 Windows 和 Android，无需登录，图片处理在设备上完成。

## 下载安装

当前版本：**v1.2.0**。

| 平台 | v1.2.0 安装包 | main 中的安装包 |
| --- | --- | --- |
| Windows | [下载 EXE](https://github.com/moumouku/fuzzy_pictures-/releases/download/v1.2.0/Foggy-v1.2.0-Windows.exe) | [直接下载 EXE](https://github.com/moumouku/fuzzy_pictures-/raw/refs/heads/main/%E9%9B%BE%E5%9B%BE.exe) |
| Android 7.0 及以上 | [下载 APK](https://github.com/moumouku/fuzzy_pictures-/releases/download/v1.2.0/Foggy-v1.2.0-Android.apk) | [直接下载 APK](https://github.com/moumouku/fuzzy_pictures-/raw/refs/heads/main/%E9%9B%BE%E5%9B%BE-%E7%9B%B8%E5%86%8C%E7%9B%B4%E8%BE%BE%E7%89%88.apk) |

Windows 下载后运行 EXE，使用系统 Microsoft Edge WebView2 Runtime。Android 下载并安装 APK；保存的图片位于 `DCIM/雾图`，保存后可直接查看图片或打开文件夹。

[所有发行版](https://github.com/moumouku/fuzzy_pictures-/releases) · [版本标签](https://github.com/moumouku/fuzzy_pictures-/tags)

## 功能

- 矩形框选、椭圆框选和自由涂抹，每个处理区域可独立设置效果与强度。
- 柔化模糊、马赛克，支持区域移动、调整大小、撤销和重做。
- 导入 JPEG、PNG、WebP、HEIC / HEIF；导出 PNG 或 JPEG，保留原图像素尺寸。
- Android 原生相册保存、另存为文件及保存后的查看入口。
- 支持触摸缩放、移动和原图对比；导出时移除原图的定位等附加信息。

单张图片上限为 80 MB、3200 万像素，单边不超过 16384 像素。关闭后不保留编辑，请及时导出。

## 本地开发与构建

使用 Node.js 22.12 及以上版本：

```sh
npm ci
npm run dev
```

`npm run dev` 启动开发服务；`npm run build` 进行类型检查并构建网页到 `dist/`。

Android 构建需要 JDK 17。设置 `FOGGY_JAVA_HOME` 指向 JDK 后运行 `npm run build:apk`，生成 `雾图-相册直达版.apk`。脚本会下载所需的官方 Android SDK 工具；详细说明见 [CONTEXT.md](CONTEXT.md)。

Windows 使用 Exeify 将 `dist/` 打包：

```sh
exeify pack --local dist --entry index.html --out 雾图.exe --title 雾图 --width 1024 --height 720
```

`npm test` 运行 Playwright 测试。若使用本机 Chrome，可设置 `PLAYWRIGHT_CHANNEL=chrome`；Firefox 与 WebKit 需要安装对应的 Playwright 浏览器。HEIC 用例需要通过 `HEIC_TEST_FILE` 提供测试图片。

## 分支与版本

只保留 `main` 分支，版本使用 `vX.Y.Z` 标签。`main` 和版本标签均包含源码、EXE 与 APK；每个正式版本另附 GitHub Release，提供两个安装包及 SHA-256 校验文件。

后续发布时先更新版本号、重新构建并提交两个安装包，再创建版本标签和对应 Release。Android 签名文件保存在本机 `.android-build/signing/`，请保留以便覆盖升级；构建缓存和签名文件不进入仓库。

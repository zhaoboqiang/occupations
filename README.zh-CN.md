# 职业演化时间轴

[English](README.md)

单页交互式可视化:世界职业的产生、派生与消亡,从采集狩猎到人工智能。

- **四种视图**(共用右侧详情面板):
  - **时间轴**:朝代式非线性压缩的时间轴,表头吸顶、年份轴吸底
  - **导览**:类 Prezi 的缩放画布,18 个章节画框,镜头在总览与单章之间推拉;← → 翻章,Esc 回总览
  - **演化树**:全部派生关系的谱系树,点击节点高亮整条谱系
  - **职业分类**:对照中国《职业分类大典》(2022年版,8 / 79 / 450 / 1639)、国际劳工组织 ISCO-08(10 / 43 / 130 / 436)与企业分类 Lightcast(1,800+),并说明本图为什么只收录样例
- **双语**(中文 / English,右上角切换):界面、数据、章节文案、来源清单全部本地化
- **16 个国家/地区**标注 + 地区筛选:中国、日本、韩国、印度、中东、埃及、中亚、中美洲、罗马、欧美诸国
- **95 个职业样例**、10 个分类、8 个时代,每个条目附参考来源。这不是职业分类:条目按“出现年份可考”选取,不求覆盖现行职业
- 交互:Ctrl/⌘ + 滚轮(或触控板双指捏合)缩放时间轴,拖动平移,点击职业条查看年代、派生链与来源
- 纯静态、零依赖、零构建

## 文件

| 文件 | 内容 |
|---|---|
| `data.js` | 数据集:时代、分类、地区、95 个职业(双语简介、年份精度、派生关系、来源)、导览章节、界面文案(中/英) |
| `app.js` | 时间轴渲染与交互:自适应标签与刻度、筛选、详情面板、视图动画;并通过 `window.OCCApp` 向扩展视图提供接口 |
| `views.js` | 扩展视图:导览画布、演化树、视图切换 |
| `index.html` / `styles.css` | 页面骨架与视觉系统(暖纸底、细线、胶囊分段控件) |

## 数据可靠性

- 年份分两级并明示:精确年份(有文献记载)与"约"(十年级或百年级,多为考古断代或学界通说)
- 官方文件:人社部新职业公告(人社厅发〔2019〕48号等,gov.cn 链接)
- 机构与媒体:中国邮政报、中国文化研究院(驿传史)、人民网、新民周刊(镖局)
- 百科交叉核对:Wikipedia(门户性来源);UNESCO 非遗名录
- 导览章节的解说只复述对应条目简介中已有的事实,不引入新的断言
- "消亡"指该职业作为主要就业形态退出历史,不排除个别从业者延续

纠错欢迎提 issue / PR,数据集中在 `data.js`。

## 本地运行

```bash
python -m http.server 8000
# 打开 http://localhost:8000
```

## 更新前端文件时

`index.html` 以 `?v=日期` 引用 `styles.css` / `data.js` / `app.js` / `views.js`,用于绕过浏览器的启发式缓存。改动这四个文件后,请同步更新这几处版本号。

导览画框展开后的高度在 `views.js`(`FH`)与 `styles.css`(`.frame.active` 的 `height`)两处各写了一次,修改时需保持一致。

## 部署

站点已上线:https://zhaoboqiang.github.io/occupations/ 。每次推送 `main` 都会通过 GitHub Actions(`.github/workflows/deploy.yml`)把仓库根目录发布出去,Pages 来源为 **GitHub Actions**。

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: '.'
      - id: deployment
        uses: actions/deploy-pages@v4
```

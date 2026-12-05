# 职业演化时间轴 / Occupations Through Time

单页交互式可视化:世界职业的产生、派生与消亡,从采集狩猎到人工智能。
An interactive single-page timeline of how occupations emerge, derive and die out.

- **双语**(中文/English,右上角切换):界面、数据、来源清单全部本地化
- **16 个国家/地区**标注 + 地区筛选:中国、日本、韩国、印度、中东、埃及、中亚、中美洲、罗马、欧美诸国……
- **94 个职业**:朝代式非线性时间轴,滚轮缩放、拖拽平移、点击查看详情与派生链
- 虚线弧表示派生关系(如 书吏 → 打字员 → 卡片穿孔员 → 数据录入员)
- 纯静态、零依赖:`index.html + styles.css + data.js + app.js`

## 数据可靠性

- 官方文件:人社部新职业公告(人社厅发〔2019〕48号 等,附 gov.cn 链接)
- 机构与博物馆:中国邮政邮票博物馆(驿传→近代邮政)
- 媒体长文:人民网《环球人物》、新民周刊(镖局史料)
- 百科交叉核对:Wikipedia / Britannica(约数条目附词条作门户来源)
- 年份分级标注:精确(文献) / “约”(十年级或百年级,考古断代)

纠错欢迎提 issue / PR,数据集中在 `data.js`。

## 本地运行

```bash
python -m http.server 8000
# 打开 http://localhost:8000
```

## 部署(可选)

仓库当前为私有,未开启在线部署。将来若要上线:把仓库改为公开(或升级套餐),在仓库设置里将 Pages 来源设为 **GitHub Actions**,并加入如下 `.github/workflows/deploy.yml`:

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

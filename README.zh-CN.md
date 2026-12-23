<div align="center">

<img src="docs/brand/wing.svg" width="44" alt="Sheer 标志：一片蝉翼" />

# Sheer · 蝉翼

**薄如蝉翼。**<br/>
一间安静的摄影棚，里面的丝袜和百褶裙，像真的一样。

**[在线体验 →](https://siwa.yliu.pw)**

[English](README.md) · **简体中文**

<img src="docs/media/hero.webp" alt="穿黑色 20 旦丝袜和藏青百褶裙的人台，暗色摄影棚" width="100%" />

</div>

## 这是什么

「蝉翼」是一个在浏览器里打开的小小织物实验室。柔光下的摄影棚里站着一个人台，穿着针织丝袜和百褶裙，你可以随意摆弄：弯起膝盖、抬起脚尖，或者捏住布料，往外拉。

布料会像真正的布料那样回应你。没有任何预先做好的动画，每一根纱线都在你触碰的那一刻实时演算出来。

名字取自「薄如蝉翼」，这也是整个项目一直在追求的那种轻薄。

## 它的特别之处

### 会蔓延的破损

<img src="docs/media/tear.webp" alt="选中撕扯工具，光标在大腿处拉扯丝袜：织物被撑得发白变透，绷开一个洞，抽丝沿着腿往下跑；随后点一下「复原」，一切恢复如初" width="100%" />

<p align="center"><sub>选中撕扯工具，拉，再松手。点一下「复原」，一切恢复如初。</sub></p>

拉扯丝袜，它会先被撑得又薄又透，然后才绷开。小洞的边缘往回缩，抽丝沿着织纹一路爬，往上到大腿，往下到小腿。破洞从来不是贴上去的贴图，所以每一次撕破都不一样。

### 有生命的裙子

<table>
  <tr>
    <td width="50%"><img src="docs/media/pose.webp" alt="光标把一侧大腿往上拖，膝盖抬起，裙褶在膝上张开，松手后还在轻轻摆动" /></td>
    <td width="50%"><img src="docs/media/march.webp" alt="从 ⋯ 菜单打开「原地踏步」，人台迈步，裙褶随之摆动，随后再关掉" /></td>
  </tr>
  <tr>
    <td align="center"><sub>拖动大腿，裙褶在膝上张开</sub></td>
    <td align="center"><sub>打开「原地踏步」，裙褶随每一步摆动</sub></td>
  </tr>
</table>

顺褶随腿的动作张开、合拢，动作停下后还会继续摆一会儿，再慢慢落回原位。摆姿势只需要直接拖动腿，身体会自己保持平衡。

### 每一种颜色，每一种厚度

<p align="center">
  <img src="docs/media/shades.webp" alt="打开材质面板，丝袜从墨黑换成裸肤、月白、酒红，再把旦数从 20 拉到 60，丝袜变得不透" width="560" />
</p>

<p align="center"><sub>点一下换颜色，拖一下从透到不透</sub></p>

<img src="docs/media/colours.webp" alt="同一双腿穿六种颜色的丝袜：墨黑、烟灰、裸肤、月白、酒红、藏青" width="100%" />

<p align="center"><sub>墨黑 · 烟灰 · 裸肤 · 月白 · 酒红 · 藏青</sub></p>

六种颜色，5 到 80 旦。薄丝袜透出皮肤的光泽，厚丝袜几乎不透；被撑开的地方会变浅变透，和真实的尼龙一样。

### 光线追踪

<table>
  <tr>
    <td width="50%"><img src="docs/media/rays-off.webp" alt="双脚特写，光线追踪关闭：地面上是一道边缘清晰的普通影子" /></td>
    <td width="50%"><img src="docs/media/rays-on.webp" alt="同一特写，光线追踪开启：双脚落在柔和的接触阴影里，投影也更柔" /></td>
  </tr>
  <tr>
    <td align="center"><sub>光线追踪 关</sub></td>
    <td align="center"><sub>光线追踪 开</sub></td>
  </tr>
</table>

在设置里打开光线追踪，光线会真正照在人台身上再弹开。双脚稳稳落在地面柔和的接触阴影里，影子越往远处越柔，双腿靠近的地方也会微微暗下去。

### 还有

- **耐看的身体**：按真实的青年女性人体测量数据搭建，皮肤在轮廓处柔和地透光，膝盖处微微泛红。
- **摄影棚般的光**：柔光箱和暗房，让每一个角度都像一张棚拍的定格。
- **听得见的质感**：布料被拉紧时会发出细碎的声响，绷断时「啪」的一声，全部在浏览器里实时合成。
- **随时重来**：可以撤销上一次撕扯，也可以一键补好全部破损，重新开始。

## 不妨试试

- 在膝盖处慢慢地拉，看织物先变得发白透亮，再绷开。
- 先选最薄的旦数，再换成最厚的，看看腿的样子怎么变化。
- 打开「原地踏步」，看裙褶一呼一吸地起伏。
- 撕破丝袜，然后绕着人台转一圈，看抽丝跑到了哪里。
- 把颜色都试一遍：墨黑、月白、酒红……

## 自己运行

```bash
git clone https://github.com/realerikk0/longing.git
cd longing
npm ci
npm run dev
```

然后用较新的电脑或手机浏览器打开 <http://localhost:5183>。

## 参考与鸣谢

- 「织物实验室」 by @liyue_ai
- 樱花兔
- 头部和双手的形体以 Blender Studio 的 [Human Base Meshes](https://www.blender.org/download/demo-files/#assets)（CC0）里 Dan Ulrich 的 “Body Female - Realistic” 为底模

## 许可

本项目暂未选择开源许可证，在此之前作者保留所有权利。

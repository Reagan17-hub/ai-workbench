# 工作台交互动效

## 源码位置

- [WorkbenchMotion.tsx](../src/components/WorkbenchMotion.tsx) 处理选中背景、计数、卡片光照和短时边框动画。
- [UsageOverview.tsx](../src/components/UsageOverview.tsx) 提供用量图、统计详情和排行。日均统计使用当前指标与币种下的非空记录，峰值相同时显示最早的日期。
- [UsageOverview.module.css](../src/components/UsageOverview.module.css) 管理图表绘制和面板展开。[globals.css](../src/app/globals.css) 管理全局导航、页面与登录动效。

## 实现选择

下列公开示例用于交互设计参考。对应效果在项目中用 React、SVG 和 CSS 独立实现。

| 参考 | 在工作台中的使用 |
| --- | --- |
| [React Bits · Aurora](https://reactbits.dev/backgrounds/aurora) | 登录页渐变光带和波浪在进场后停止，保留静态背景。 |
| [Aceternity UI · Card Spotlight](https://ui.aceternity.com/components/card-spotlight) | 鼠标移动时让指标卡局部高亮。启用工作台反重力光标时交给原有光标处理。 |
| [Motion Primitives · Animated Number](https://motion-primitives.com/docs/animated-number) | 请求与 Tokens 过渡沿用原有数字格式。快速切换时从当前显示值继续。 |
| [Cult UI · Expandable](https://www.cult-ui.com/docs/components/expandable) | 趋势详情在图表上方展开并保留键盘焦点。 |
| [Animate UI · Highlight](https://animate-ui.com/docs/primitives/animate-ui/highlight) | 用一个背景指示当前选中的链接或按钮。尺寸改变时重算位置。 |

[来源于 Libraries.dev 的 Border Beam](https://libraries.dev/beam) 通过 npm 依赖 `border-beam@1.4.1` 使用。仅在打开统计详情后短暂挂载。切换到后台或减少动态效果时停止。

## 回归检查

1. 快速切换周期和图表指标。停下后核对选中项与数字，切换图形时保留同一日期。
2. 查看实扣及统计详情，随后隐藏金额。检查图表、排行和钱包均不显示金额。
3. 打开减少动态效果并重新进入页面。核对计数直接到达最终值，统计详情立即展开，边框动效停用。
4. 用键盘聚焦图表，按左右方向键逐日查看，Home 和 End 定位首尾。窄屏使用日期选择框查看较长的时间序列。

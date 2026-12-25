# 油价窗口维护

GitHub Pages 从 main 构建。国内价格只读仓库根目录 benchmarks.json，工作日日历只读 index.html。旧站仅作国际行情的备用接口。

- 调价窗口次日核对国家发改委和广东省价格表。实际调价时更新 gas.prices、effectiveDate、source，carry 置 0，删除 carryDate，skippedWindows 设为空数组。搁浅时保留现价和生效日，以窗口日记录 carryDate 和累计 carry（元/吨，涨正跌负），同一窗口只记一次。估算须注明来源，无法核实则报告。
- 每月按国航官方公告的出票生效日期维护 air.effectiveDate、shortFee 和 longFee，保留校准系数。
- 年初按国务院办公厅通知维护 index.html 的 mainlandHolidays、mainlandMakeupDays 和 buildGasCalendar 截止日期，并核对排期。
- 提交前校验 JSON 和变更范围。推送 main 后 GitHub Actions 自动运行 node build.mjs。检查 Publish fuel price window 成功，并核对线上 index.html 的 window.__SITE_DATA__.benchmarks 和 benchmarks.json。若源码正确但发布失败，重试该次失败作业并核验，避免重复提交。

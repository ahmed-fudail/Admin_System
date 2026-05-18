import fs from "fs";

let content = fs.readFileSync("src/components/AppraisalSubcomponents.tsx", "utf-8");

content = content.replace(/\{'\{EmpName\}'\}/g, "{'EmpName'}");
content = content.replace(/\{'\{EmpID\}'\}/g, "{'EmpID'}");
content = content.replace(/\{'\{EmpJob\}'\}/g, "{'EmpJob'}");
content = content.replace(/\{'\{EmpDept\}'\}/g, "{'EmpDept'}");
content = content.replace(/\{'\{finalTotalScore\}'\}/g, "{'finalTotalScore'}");
content = content.replace(/\{'\{finalRating\}'\}/g, "{'finalRating'}");
content = content.replace(/\{'\{criteria_' \+ \(i \+ 1\) \+ '_avg\}'\}/g, "{'criteria_' + (i + 1) + '_avg'}");
content = content.replace("استخدم هذه الكلمات (بين أقواس معقوفة أو كـ Bookmarks)", "استخدم هذه الكلمات بالضبط (بدون أقواس، كـ Bookmarks أو نصوص مطابقة مباشرة)");

fs.writeFileSync("src/components/AppraisalSubcomponents.tsx", content);

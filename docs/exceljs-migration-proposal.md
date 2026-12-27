# ExcelJS Dependency Migration Proposal (GST Report Export)

**Status:** Proposal only — **no dependency change or code migration applied.** `exceljs@4.4.0` remains installed and passing all tests in [server/gst-reports.test.js](file:///d:/project/UVS-Prime-Source-20261226-145922/UVS-Prime-Fixed/server/gst-reports.test.js).

## 1. Current Risk & Usage

Dependency path (`npm ls exceljs unzipper uuid --all`):

```text
exceljs@4.4.0          (high — latest on npm, published 2023-10-19)
+-- unzipper@0.10.14   (high — GHSA-2756-j7rr-9464, Zip Slip <= 0.12.4)
`-- uuid@8.3.2         (moderate — GHSA-w5hq-g745-h8pq, < 11.1.1)
```

Actual usage in the repository ([server/gst-report.js](file:///d:/project/UVS-Prime-Source-20261226-145922/UVS-Prime-Fixed/server/gst-report.js)):
- **Write-only:** Calls `new ExcelJS.Workbook()` and `workbook.xlsx.writeBuffer()` only. Never calls `.read()`, `.readFile()`, or `.load()` on untrusted files, so `unzipper` is not executed in production paths.
- **Features relied upon by `generateGstWorkbook()`:**
  - Two worksheets: `GST Sales Register` and `GST Summary`
  - Workbook metadata (`creator`, `subject`, `title`, `created`, `modified`)
  - Frozen header panes (`ySplit: 4`)
  - Merged title/subtitle/limitation cells
  - Header styling (bold white text, `#263B55` solid fill, thin bottom border, wrap text, row heights)
  - Alternating zebra striping (`#F5F8FB`)
  - Explicit column widths and `autoFilter` ranges
  - Custom number formats: currency (`₹#,##0.00;[Red]-₹#,##0.00;–`), dates (`dd mmm yyyy`), GST rate (`0%`), quantity (`#,##0.00`), text override (`@`)
  - Bold summary total row (note: numeric values are written directly from `report.summary`, not Excel formulas)

## 2. Why Automated Fixes Were Rejected

- `npm audit fix --force` proposes **downgrading** `exceljs` from `4.4.0` to `1.7.0` (breaking major downgrade, removes/alters APIs and reintroduces old bugs).
- Forcing `overrides` on `uuid@11+` risks breaking CommonJS `require('uuid')` inside `exceljs@4.4.0`.
- Forcing `overrides` on `unzipper@0.12.5` does not eliminate the `uuid` advisory or restore upstream maintenance to `exceljs`.

## 3. Options Evaluated

| Option | Pros | Cons / Risks | Recommendation |
|---|---|---|---|
| **A. Stay on `exceljs@4.4.0` temporarily (write-only)** | Zero regression risk; full styling/format fidelity; `unzipper` path unused | Leaves 2 high + 1 moderate audit entries unresolved | **Short-term interim** while planning migration |
| **B. Migrate to `write-excel-file` (4.1.x)** | Actively maintained; zero `unzipper`/`uuid` chain; write-only XLSX; supports multiple sheets, column widths, number formats, bold/colors/alignment/borders, merged cells, `Date` types, frozen panes (`stickyRowsCount`) | Slightly different API; verify `₹#,##0.00;[Red]-₹#,##0.00;–` custom format, `autoFilter` support, and workbook metadata (`creator`/`title`) in LibreOffice + Excel | **Primary candidate** — prototype on a branch |
| **C. Add CSV export alongside XLSX and evaluate `excelize`/Python worker** | Eliminates JS spreadsheet CVEs completely | Loses native XLSX styling/sheets unless backed by another runtime | Optional fallback if Option B lacks `autoFilter` or exact formatting |
| **D. `xlsx` (SheetJS npm registry)** | Popular | Public npm registry version (`0.18.5`) is stale with known CVEs; community styling requires forks | **Reject** |

## 4. Proposed Safe Migration Steps (When Approved)

1. Prototype a drop-in `generateGstWorkbook()` implementation with `write-excel-file@4.1.x` in a separate branch (do not remove `exceljs` yet).
2. Capture a golden snapshot of `report` fixtures (multi-rate orders, `0%` GST, missing tax snapshots, cancelled orders, long product names, negative/zero values, UTC boundary dates).
3. Compare generated workbooks side-by-side in **Microsoft Excel** and **LibreOffice Calc** for:
   - Exact cell values, numeric precision (paise rounding), and UTC date rendering (`dd mmm yyyy`)
   - Currency (`₹`), percentage (`0%`), quantity, and text (`@`) number formats
   - Frozen headers, merged title/limitation rows, column widths, borders, zebra fills, and `autoFilter`
   - Workbook opening with zero repair warnings
4. Keep `server/gst-reports.test.js` green (replace its `ExcelJS` reader in tests with an independent minimal XML/zip assertion or approved test devDependency only after parity sign-off).
5. Run `npm audit` and verify `exceljs`, `unzipper`, and `uuid` advisories are gone before removing `exceljs`.

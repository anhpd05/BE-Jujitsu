# Quy tắc riêng của repo

Quy tắc nằm trong `rules/`. **Trước khi làm việc thuộc một danh mục dưới đây, đọc file tương ứng và làm theo checklist
trong đó.** Quy tắc ở `rules/` ưu tiên hơn mặc định của generator Nx và hướng dẫn Nx bên dưới.

| Danh mục | Đọc khi | File |
|---|---|---|
| Tạo app | Chạy `nx g @nx/nest:application`, thêm service mới | [rules/tao-app.md](rules/tao-app.md) |
| Tạo lib | Chạy `nx g @nx/js:library` / `@nx/nest:library`; sửa `package.json` của lib | [rules/tao-lib.md](rules/tao-lib.md) |
| Import, phụ thuộc | Viết `import` tới `@org/*`; thêm/bỏ `dependencies`; cài thư viện npm | [rules/import-phu-thuoc.md](rules/import-phu-thuoc.md) |
| Task | Thêm/sửa `"nx".targets`, `targetDefaults`, `dependsOn`, `inputs` | [rules/task.md](rules/task.md) |
| Hạ tầng, deploy | Sửa `docker-compose.infra.yml`, `.env`; đổi chuỗi kết nối DB; đưa app vào Docker hoặc lên VPS | [rules/ha-tang-docker.md](rules/ha-tang-docker.md) |
| Trước commit | **Mọi** commit | [rules/truoc-commit.md](rules/truoc-commit.md) |
| Sự cố | Task, cache, import chạy không như mong đợi | [rules/xu-ly-su-co.md](rules/xu-ly-su-co.md) |

Ba luật hay bị vi phạm nhất:

1. Import lib theo từng file: `@org/<lib>/<file>`, không `@org/<lib>`; lib không có `src/index.ts`.
2. Service không import code của service khác; dùng chung qua `libs/`, gọi nhau lúc chạy qua TCP hoặc RabbitMQ.
3. Chạy `npx nx sync:check` và `npx nx run-many -t lint test build typecheck` thành công trước khi commit.

Kiến trúc dự án: `README.md`, `../Docs/README.md`, `../Docs/kien-truc/`.

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->

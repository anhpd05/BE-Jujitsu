const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

module.exports = {
  output: {
    path: join(__dirname, 'dist'), // thư mục build ra sẽ nằm trong apps/identity/dist
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc', // sử dụng tsc để biên dịch typescript sang javascript
      main: './src/main.ts', // bắt đầu đọc từ file này, rồi lần theo các lệnh import để tìm các file khác
      // dist/cli.js: lệnh migrate/seed chạy ngoài NestJS (nx run identity:migrate | identity:seed)
      additionalEntryPoints: [
        { entryName: 'cli', entryPath: './src/core/database/cli.ts' },
      ],
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'], // chép nguyên thư mục assets sang thư mục vào bản build
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: false,
      sourceMap: true,
      // Đọc kiểu TypeScript của file *.dto.ts, *.entity.ts để Swagger tự có schema, không phải viết @ApiProperty từng field.
      // Có plugin thì ts-loader biên dịch đầy đủ theo tsconfig.app.json, nên file đó phải đặt emitDeclarationOnly: false.
      transformers: [
        {
          name: '@nestjs/swagger/plugin',
          options: { introspectComments: true },
        },
      ],
    }),
    // Nx bật experimentalWatchApi cho ts-loader. Ở chế độ đó ts-loader lấy JS từ state tăng dần (out-tsc/*.tsbuildinfo),
    // file mà `tsc --build --emitDeclarationOnly` (target typecheck) ghi chung: main.ts có lúc nhận nhầm JS của file
    // khác hoặc không có JS. Tắt đi để ts-loader biên dịch đúng file được yêu cầu; transformer Swagger vẫn chạy.
    {
      apply(compiler) {
        // So theo đường dẫn: ts-loader là phụ thuộc của @nx/webpack, không khai ở package.json gốc.
        const tsRule = compiler.options.module.rules.find(
          (rule) => rule && /[\\/]ts-loader[\\/]/.test(rule.loader ?? ''),
        );
        if (!tsRule)
          throw new Error(
            'Không thấy rule ts-loader do NxAppWebpackPlugin tạo',
          );
        tsRule.options.experimentalWatchApi = false;
      },
    },
  ],
};

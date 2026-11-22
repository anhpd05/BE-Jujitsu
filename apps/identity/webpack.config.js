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
        { entryName: 'cli', entryPath: './src/database/cli.ts' },
      ],
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'], // chép nguyên thư mục assets sang thư mục vào bản build
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: false,
      sourceMap: true,
    }),
  ],
};

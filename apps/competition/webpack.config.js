const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

module.exports = {
  output: {
    path: join(__dirname, 'dist'),
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'],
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
  ],
};

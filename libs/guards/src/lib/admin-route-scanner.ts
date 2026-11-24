// Quét mọi route gắn @AdminRoute('<code>') trong app, kiểm khớp danh mục @org/contracts/permissions.
// App phải import DiscoveryModule (@nestjs/core) để Nest cung cấp DiscoveryService, MetadataScanner.
// Chưa hỗ trợ RouterModule và versioning (chưa service nào dùng): 2 thứ này đổi path của route.
import { Injectable, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ApplicationConfig } from '@nestjs/core/application-config';
import type { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';
import { LegacyRouteConverter } from '@nestjs/core/router/legacy-route-converter';
import { RoutePathFactory } from '@nestjs/core/router/route-path-factory';
import {
  ALL_PERMISSIONS,
  PERMISSION_METHODS,
  type IPermissionDef,
  type PermissionMethod,
} from '@org/contracts/permissions';
import {
  ROUTE_ACCESS_METADATA,
  toPermissionPath,
  type RouteAccess,
} from './auth.guard';

// Class controller như DiscoveryService trả về.
type ControllerClass = NonNullable<InstanceWrapper['metatype']>;

// Một route @AdminRoute('<code>') đã kiểm khớp danh mục; path cùng dạng với toPermissionPath(req.route.path).
export interface IAdminRoutePermission {
  code: string;
  method: PermissionMethod;
  path: string;
}

// Tham số của scanAdminRoutes: globalPrefix = giá trị app.setGlobalPrefix của app (identity 'api', competition
// 'api/competition'); catalog chỉ để spec truyền danh mục thử, app không truyền.
export interface IScanAdminRoutesOptions {
  globalPrefix: string;
  catalog?: Readonly<Record<string, IPermissionDef>>;
}

// Quyền vừa quét, kèm tên hàm khai báo nó (vd 'AdminUsersController.lockUser') để báo lỗi chỉ đúng chỗ.
interface IScannedAdminRoute extends IAdminRoutePermission {
  routeName: string;
}

@Injectable()
export class AdminRouteScanner {
  // Bộ ghép path mà chính NestJS dùng khi đăng ký route → path quét ra luôn giống path guard so.
  private readonly routePathFactory = new RoutePathFactory(
    new ApplicationConfig(),
  );

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly metadataScanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  // Trả quyền của mọi route @AdminRoute('<code>') trong app. Ném lỗi (app dừng khởi động) khi: code không có trong
  // danh mục, method/path của route khác danh mục, method không hỗ trợ, 2 hàm trùng method + path.
  scanAdminRoutes({
    globalPrefix,
    catalog = ALL_PERMISSIONS,
  }: IScanAdminRoutesOptions): IAdminRoutePermission[] {
    const scannedRoutes = this.discovery
      .getControllers()
      .flatMap(({ metatype }) =>
        metatype
          ? this.scanControllerRoutes(metatype, globalPrefix, catalog)
          : [],
      );
    return removeDuplicateRoutes(scannedRoutes);
  }

  // Quét 1 controller: mỗi hàm route có @AdminRoute('<code>') cho ra 1 quyền
  // (hoặc nhiều quyền nếu controller/hàm khai nhiều path, vd @Get(['a', 'b'])).
  private scanControllerRoutes(
    controller: ControllerClass,
    globalPrefix: string,
    catalog: Readonly<Record<string, IPermissionDef>>,
  ): IScannedAdminRoute[] {
    const controllerPaths = toPathList(
      this.reflector.get<string | string[] | undefined>(
        PATH_METADATA,
        controller,
      ),
    );
    const normalizedPrefix = globalPrefix.replace(/^\/+|\/+$/g, '');
    return this.metadataScanner
      .getAllMethodNames(controller.prototype)
      .flatMap((methodName) => {
        const handler: unknown = controller.prototype[methodName];
        if (typeof handler !== 'function') return [];
        const requestMethod = this.reflector.get<RequestMethod | undefined>(
          METHOD_METADATA,
          handler,
        );
        if (requestMethod === undefined) return []; // hàm thường, không phải route

        // Đọc giống guard: decorator trên hàm đè decorator trên class.
        const access = this.reflector.getAllAndOverride<
          RouteAccess | undefined
        >(ROUTE_ACCESS_METADATA, [handler, controller]);
        if (access?.kind !== 'admin' || access.access !== 'PERMISSION') {
          return [];
        }

        const routeName = `${controller.name}.${methodName}`;
        const def: IPermissionDef | undefined = catalog[access.code];
        if (!def) {
          throw new Error(
            `@AdminRoute('${access.code}') không có trong danh mục quyền (${routeName})`,
          );
        }
        const method = toPermissionMethod(requestMethod, routeName);
        const methodPaths = toPathList(
          this.reflector.get<string | string[] | undefined>(
            PATH_METADATA,
            handler,
          ),
        );
        return controllerPaths.flatMap((controllerPath) =>
          methodPaths.flatMap((methodPath) =>
            this.buildRoutePaths(controllerPath, methodPath).map((path) => {
              // Tính path quyền giống guard: ghép global prefix rồi bỏ '/api'.
              const permissionPath = toPermissionPath(
                `/${normalizedPrefix}${path}`,
              );
              if (method !== def.method || permissionPath !== def.path) {
                throw new Error(
                  `${routeName} là ${method} ${permissionPath} nhưng danh mục ${access.code} ghi ${def.method} ${def.path}`,
                );
              }
              return {
                code: access.code,
                method,
                path: permissionPath,
                routeName,
              };
            }),
          ),
        );
      });
  }

  // Ghép path controller + path hàm thành path guard sẽ so, vd 'admin/users' + ':id' → '/admin/users/:id'.
  private buildRoutePaths(
    controllerPath: string,
    methodPath: string,
  ): string[] {
    return (
      this.routePathFactory
        .create({ ctrlPath: controllerPath, methodPath })
        // Express 5 đổi cú pháp cũ ('*', '(.*)') thành '{*path}' trước khi đăng ký route; làm y hệt để khớp req.route.path.
        .map((path) => LegacyRouteConverter.tryConvert(path, { logs: false }))
    );
  }
}

// @Controller(['a', 'b']) / @Get(['x', 'y']) cho nhiều path; không khai path thì là chuỗi rỗng.
function toPathList(path: string | string[] | undefined): string[] {
  return Array.isArray(path) ? path : [path ?? ''];
}

// Đổi method của Nest (số) sang chữ 'GET', 'POST'...; bảng permissions chỉ nhận GET/POST/PUT/PATCH/DELETE,
// nên @All, @Head... gắn quyền thì báo lỗi lúc khởi động.
function toPermissionMethod(
  requestMethod: RequestMethod,
  routeName: string,
): PermissionMethod {
  const methodName = RequestMethod[requestMethod];
  const method = PERMISSION_METHODS.find((m) => m === methodName);
  if (!method) {
    throw new Error(
      `@AdminRoute('<code>') không dùng được với method ${methodName} (${routeName})`,
    );
  }
  return method;
}

// Giữ mỗi (method + path) một dòng. Cùng 1 hàm xuất hiện 2 lần (controller nằm trong 2 module) thì bỏ bản lặp;
// 2 hàm KHÁC nhau cùng method + path thì báo lỗi nêu cả 2 tên, vì Postgres không upsert 2 dòng cùng khóa trong 1 lệnh.
function removeDuplicateRoutes(
  scannedRoutes: IScannedAdminRoute[],
): IAdminRoutePermission[] {
  const routesByKey = new Map<string, IScannedAdminRoute>();
  for (const route of scannedRoutes) {
    const key = `${route.method} ${route.path}`;
    const existingRoute = routesByKey.get(key);
    if (!existingRoute) {
      routesByKey.set(key, route);
    } else if (existingRoute.routeName !== route.routeName) {
      throw new Error(
        `${key} được khai ở 2 hàm: ${existingRoute.routeName} và ${route.routeName}`,
      );
    }
  }
  return [...routesByKey.values()].map(({ code, method, path }) => ({
    code,
    method,
    path,
  }));
}

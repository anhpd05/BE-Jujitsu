// Quét mọi route gắn @AdminRoute({ module, name }) trong app → danh sách quyền để app ghi vào bảng permissions.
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
  ROUTE_ACCESS_METADATA,
  type IPermissionLabel,
  type RouteAccess,
} from './auth.guard';
import {
  PERMISSION_METHODS,
  PERMISSION_MODULE_MAX_LENGTH,
  PERMISSION_NAME_MAX_LENGTH,
  PERMISSION_PATH_MAX_LENGTH,
  type PermissionMethod,
} from './auth.model';

// Class controller như DiscoveryService trả về.
type ControllerClass = NonNullable<InstanceWrapper['metatype']>;

export interface IAdminRoutePermission {
  module: string;
  name: string;
  method: PermissionMethod;
  path: string; // cùng dạng với toPermissionPath(req.route.path) mà guard so: không có /api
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

  // Trả về quyền của mọi route @AdminRoute({ module, name }) trong app, mỗi (method + path) một dòng.
  // Báo lỗi (app dừng khởi động) khi: module/name rỗng hoặc quá dài, method không hỗ trợ, 2 hàm trùng method + path.
  scanAdminRoutes(): IAdminRoutePermission[] {
    const scannedRoutes = this.discovery
      .getControllers()
      .flatMap(({ metatype }) =>
        metatype ? this.scanControllerRoutes(metatype) : [],
      );
    return removeDuplicateRoutes(scannedRoutes);
  }

  // Quét 1 controller: mỗi hàm route có @AdminRoute({ module, name }) cho ra 1 quyền
  // (hoặc nhiều quyền nếu controller/hàm khai nhiều path, vd @Get(['a', 'b'])).
  private scanControllerRoutes(
    controller: ControllerClass,
  ): IScannedAdminRoute[] {
    const controllerPaths = toPathList(
      this.reflector.get<string | string[] | undefined>(
        PATH_METADATA,
        controller,
      ),
    );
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
        if (access?.kind !== 'admin' || access.anyAdmin) return [];

        const routeName = `${controller.name}.${methodName}`;
        validatePermissionLabel(access.permission, routeName);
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
              assertTextFits(
                'path',
                path,
                PERMISSION_PATH_MAX_LENGTH,
                routeName,
              );
              return { ...access.permission, method, path, routeName };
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
      `@AdminRoute({ module, name }) không dùng được với method ${methodName} (${routeName})`,
    );
  }
  return method;
}

// Kiểm module, name của @AdminRoute có chữ và vừa cột bảng permissions; sai thì báo lỗi nêu tên hàm.
function validatePermissionLabel(
  label: IPermissionLabel,
  routeName: string,
): void {
  assertTextFits(
    'module',
    label.module,
    PERMISSION_MODULE_MAX_LENGTH,
    routeName,
  );
  assertTextFits('name', label.name, PERMISSION_NAME_MAX_LENGTH, routeName);
}

// Báo lỗi nếu chuỗi rỗng (chỉ có khoảng trắng) hoặc dài quá maxLength ký tự.
// Đếm bằng [...text] (theo ký tự như Postgres), không dùng text.length (đếm theo UTF-16).
function assertTextFits(
  field: string,
  text: string,
  maxLength: number,
  routeName: string,
): void {
  if (text.trim() === '' || [...text].length > maxLength) {
    throw new Error(
      `@AdminRoute: ${field} phải có 1-${maxLength} ký tự (${routeName}), đang là "${text}"`,
    );
  }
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
  return [...routesByKey.values()].map(({ module, name, method, path }) => ({
    module,
    name,
    method,
    path,
  }));
}

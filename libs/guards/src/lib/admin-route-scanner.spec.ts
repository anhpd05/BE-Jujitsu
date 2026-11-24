import {
  All,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Req,
  type INestApplication,
  type Type,
} from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  ALL_PERMISSIONS,
  type IPermissionDef,
} from '@org/contracts/permissions';
import { AdminRouteScanner } from './admin-route-scanner';
import { AdminRoute, Public, toPermissionPath } from './auth.guard';
import { API_PREFIX } from './auth.model';

interface IRouteRequest {
  route: { path: string };
}

// Mỗi route trả lại path mà guard sẽ so (toPermissionPath(req.route.path)), để đối chiếu với kết quả quét.
@Controller('admin/users')
class AdminUsersController {
  @AdminRoute('USERS_LIST')
  @Get()
  listUsers(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute('USERS_UPDATE')
  @Patch(':id/lock')
  lockUser(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute('ANY_ADMIN')
  @Get('summary')
  getSummary() {
    return 'ok';
  }

  @AdminRoute('SUPER_ADMIN')
  @Post('super')
  superAdminOnly() {
    return 'ok';
  }

  @Public()
  @Get('count')
  countUsers() {
    return 'ok';
  }
}

// '/' thừa ở đầu, cuối path vẫn ra đúng.
@Controller('/admin/tags/')
class AdminTagsController {
  @AdminRoute('USERS_DELETE')
  @Delete('/:id/')
  removeTag(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }
}

// Các kiểu path Nest/Express 5 xử lý đặc biệt: tham số tùy chọn, wildcard kiểu cũ, '/' lặp. Mỗi hàm một code khác nhau.
@Controller('admin/files')
class AdminFilesController {
  @AdminRoute('USERS_DETAIL')
  @Get('{/:id}')
  getOptionalFile(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute('PERMISSIONS_LIST')
  @Get('legacy/*')
  getLegacyWildcard(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute('ROLES_LIST')
  @Get('all/(.*)')
  getLegacyRegexWildcard(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute('ADMINS_LIST')
  @Get('//raw//')
  getRawFile(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }
}

// Danh mục thử cho 3 controller trên: khóa là code thật, method/path đổi theo route của spec.
const FILES_CATALOG: Readonly<Record<string, IPermissionDef>> = {
  USERS_LIST: ALL_PERMISSIONS.USERS_LIST,
  USERS_UPDATE: {
    ...ALL_PERMISSIONS.USERS_UPDATE,
    path: '/admin/users/:id/lock',
  },
  USERS_DELETE: { ...ALL_PERMISSIONS.USERS_DELETE, path: '/admin/tags/:id' },
  USERS_DETAIL: { ...ALL_PERMISSIONS.USERS_DETAIL, path: '/admin/files{/:id}' },
  PERMISSIONS_LIST: {
    ...ALL_PERMISSIONS.PERMISSIONS_LIST,
    path: '/admin/files/legacy/{*path}',
  },
  ROLES_LIST: {
    ...ALL_PERMISSIONS.ROLES_LIST,
    path: '/admin/files/all/{*path}',
  },
  ADMINS_LIST: { ...ALL_PERMISSIONS.ADMINS_LIST, path: '/admin/files//raw/' },
};

// URL mẫu để gọi từng path quét được; path quét sai thì không có trong bảng này và test báo lỗi.
const SAMPLE_URL_BY_PATH: Record<string, string> = {
  '/admin/users': '/admin/users',
  '/admin/users/:id/lock': '/admin/users/1/lock',
  '/admin/tags/:id': '/admin/tags/1',
  '/admin/files{/:id}': '/admin/files/1',
  '/admin/files/legacy/{*path}': '/admin/files/legacy/a/b',
  '/admin/files/all/{*path}': '/admin/files/all/a',
  '/admin/files//raw/': '/admin/files//raw/',
};

@Controller('admin/jobs')
class AdminJobsController {
  @AdminRoute('USERS_LIST')
  @All('run')
  runJob() {
    return 'ok';
  }
}

@Controller('admin/dup')
class FirstDuplicateController {
  @AdminRoute('USERS_CREATE')
  @Post()
  createFirst() {
    return 'ok';
  }
}

@Controller('admin/dup')
class SecondDuplicateController {
  @AdminRoute('USERS_RESTORE')
  @Post()
  createSecond() {
    return 'ok';
  }
}

// Danh mục thử cho 2 controller trùng: 2 code khác nhau nhưng cùng POST /admin/dup.
const DUPLICATE_CATALOG: Readonly<Record<string, IPermissionDef>> = {
  USERS_CREATE: { ...ALL_PERMISSIONS.USERS_CREATE, path: '/admin/dup' },
  USERS_RESTORE: { ...ALL_PERMISSIONS.USERS_RESTORE, path: '/admin/dup' },
};

// Route /admin/mismatch khác path danh mục ROLES_LIST ('/admin/roles').
@Controller('admin/mismatch')
class AdminMismatchController {
  @AdminRoute('ROLES_LIST')
  @Get()
  getMismatch() {
    return 'ok';
  }
}

// Controller của service có prefix riêng (competition: 'api/competition').
@Controller('admin/x')
class CompetitionAdminController {
  @AdminRoute('PERMISSIONS_LIST')
  @Get()
  getCompetitionItem() {
    return 'ok';
  }
}

// Dựng app test chỉ có các controller truyền vào, kèm AdminRouteScanner.
async function createApp(controllers: Type[]): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [DiscoveryModule],
    controllers,
    providers: [AdminRouteScanner],
  }).compile();
  return moduleRef.createNestApplication({ logger: false });
}

describe('AdminRouteScanner', () => {
  let app: INestApplication;

  afterEach(() => app.close());

  it("chỉ lấy route @AdminRoute('<code>'), bỏ ANY_ADMIN, SUPER_ADMIN và @Public", async () => {
    app = await createApp([AdminUsersController, AdminTagsController]);
    const routes = app
      .get(AdminRouteScanner)
      .scanAdminRoutes({ globalPrefix: API_PREFIX, catalog: FILES_CATALOG });
    expect(routes).toEqual([
      { code: 'USERS_LIST', method: 'GET', path: '/admin/users' },
      { code: 'USERS_UPDATE', method: 'PATCH', path: '/admin/users/:id/lock' },
      { code: 'USERS_DELETE', method: 'DELETE', path: '/admin/tags/:id' },
    ]);
  });

  it('path quét được trùng path guard thấy khi request thật (cả {/:id}, *, (.*), // )', async () => {
    app = await createApp([
      AdminUsersController,
      AdminTagsController,
      AdminFilesController,
    ]);
    app.setGlobalPrefix(API_PREFIX);
    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();

    const routes = app
      .get(AdminRouteScanner)
      .scanAdminRoutes({ globalPrefix: API_PREFIX, catalog: FILES_CATALOG });
    expect(routes.map((route) => route.path).sort()).toEqual(
      Object.keys(SAMPLE_URL_BY_PATH).sort(),
    );
    for (const route of routes) {
      const url = `${baseUrl}/${API_PREFIX}${SAMPLE_URL_BY_PATH[route.path]}`;
      const response = await fetch(url, { method: route.method });
      expect(await response.text()).toBe(route.path);
    }
  });

  it('@All gắn code thì báo lỗi (bảng permissions không nhận method ALL)', async () => {
    app = await createApp([AdminJobsController]);
    expect(() =>
      app.get(AdminRouteScanner).scanAdminRoutes({ globalPrefix: API_PREFIX }),
    ).toThrow('AdminJobsController.runJob');
  });

  it('2 hàm cùng method + path thì báo lỗi nêu cả 2 hàm', async () => {
    app = await createApp([
      FirstDuplicateController,
      SecondDuplicateController,
    ]);
    expect(() =>
      app.get(AdminRouteScanner).scanAdminRoutes({
        globalPrefix: API_PREFIX,
        catalog: DUPLICATE_CATALOG,
      }),
    ).toThrow(
      'FirstDuplicateController.createFirst và SecondDuplicateController.createSecond',
    );
  });

  it('route có path khác danh mục thì báo lỗi chứa tên hàm và code', async () => {
    app = await createApp([AdminMismatchController]);
    const scan = () =>
      app.get(AdminRouteScanner).scanAdminRoutes({ globalPrefix: API_PREFIX });
    expect(scan).toThrow('AdminMismatchController.getMismatch');
    expect(scan).toThrow('ROLES_LIST');
  });

  it('code không có trong danh mục thì báo lỗi "không có trong danh mục quyền"', async () => {
    app = await createApp([AdminMismatchController]);
    expect(() =>
      app
        .get(AdminRouteScanner)
        .scanAdminRoutes({ globalPrefix: API_PREFIX, catalog: {} }),
    ).toThrow('không có trong danh mục quyền');
  });

  it("globalPrefix 'api/competition' với route admin/x cho path /competition/admin/x", async () => {
    app = await createApp([CompetitionAdminController]);
    const catalog: Readonly<Record<string, IPermissionDef>> = {
      PERMISSIONS_LIST: {
        ...ALL_PERMISSIONS.PERMISSIONS_LIST,
        appService: 'competition',
        path: '/competition/admin/x',
      },
    };
    expect(
      app
        .get(AdminRouteScanner)
        .scanAdminRoutes({ globalPrefix: 'api/competition', catalog }),
    ).toEqual([
      { code: 'PERMISSIONS_LIST', method: 'GET', path: '/competition/admin/x' },
    ]);
  });
});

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
import { AdminRouteScanner } from './admin-route-scanner';
import { AdminRoute, Public, toPermissionPath } from './auth.guard';
import { API_PREFIX, PERMISSION_MODULE_MAX_LENGTH } from './auth.model';

interface IRouteRequest {
  route: { path: string };
}

// Mỗi route trả lại path mà guard sẽ so (toPermissionPath(req.route.path)), để đối chiếu với kết quả quét.
@Controller('admin/users')
class AdminUsersController {
  @AdminRoute({ module: 'Fan', name: 'Xem danh sách fan' })
  @Get()
  listUsers(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute({ module: 'Fan', name: 'Khóa fan' })
  @Patch(':id/lock')
  lockUser(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @AdminRoute('ANY_ADMIN')
  @Get('summary')
  getSummary() {
    return 'ok';
  }

  @Public()
  @Get('count')
  countUsers() {
    return 'ok';
  }
}

// Decorator đặt trên class: áp cho mọi route; '/' thừa ở đầu, cuối path vẫn ra đúng.
@AdminRoute({ module: 'Thẻ', name: 'Quản lý thẻ' })
@Controller('/admin/tags/')
class AdminTagsController {
  @Delete('/:id/')
  removeTag(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }
}

// Các kiểu path Nest/Express 5 xử lý đặc biệt: tham số tùy chọn, wildcard kiểu cũ, '/' lặp.
@AdminRoute({ module: 'Tệp', name: 'Quản lý tệp' })
@Controller('admin/files')
class AdminFilesController {
  @Get('{/:id}')
  getOptionalFile(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @Get('legacy/*')
  getLegacyWildcard(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @Get('all/(.*)')
  getLegacyRegexWildcard(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }

  @Get('//raw//')
  getRawFile(@Req() req: IRouteRequest) {
    return toPermissionPath(req.route.path);
  }
}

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
  @AdminRoute({ module: 'Hệ thống', name: 'Chạy job' })
  @All('run')
  runJob() {
    return 'ok';
  }
}

@Controller('admin/dup')
class FirstDuplicateController {
  @AdminRoute({ module: 'Trùng', name: 'Tạo lần 1' })
  @Post()
  createFirst() {
    return 'ok';
  }
}

@Controller('admin/dup')
class SecondDuplicateController {
  @AdminRoute({ module: 'Trùng', name: 'Tạo lần 2' })
  @Post()
  createSecond() {
    return 'ok';
  }
}

@Controller('admin/long')
class LongModuleController {
  @AdminRoute({
    module: 'x'.repeat(PERMISSION_MODULE_MAX_LENGTH + 1),
    name: 'Quá dài',
  })
  @Get()
  getLong() {
    return 'ok';
  }
}

@Controller('admin/blank')
class BlankNameController {
  @AdminRoute({ module: 'Trống', name: '   ' })
  @Get()
  getBlank() {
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

  it('chỉ lấy route @AdminRoute({ module, name }), bỏ ANY_ADMIN và @Public', async () => {
    app = await createApp([AdminUsersController, AdminTagsController]);
    const routes = app.get(AdminRouteScanner).scanAdminRoutes();
    expect(routes).toEqual([
      {
        module: 'Fan',
        name: 'Xem danh sách fan',
        method: 'GET',
        path: '/admin/users',
      },
      {
        module: 'Fan',
        name: 'Khóa fan',
        method: 'PATCH',
        path: '/admin/users/:id/lock',
      },
      {
        module: 'Thẻ',
        name: 'Quản lý thẻ',
        method: 'DELETE',
        path: '/admin/tags/:id',
      },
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

    const routes = app.get(AdminRouteScanner).scanAdminRoutes();
    expect(routes.map((route) => route.path).sort()).toEqual(
      Object.keys(SAMPLE_URL_BY_PATH).sort(),
    );
    for (const route of routes) {
      const url = `${baseUrl}/${API_PREFIX}${SAMPLE_URL_BY_PATH[route.path]}`;
      const response = await fetch(url, { method: route.method });
      expect(await response.text()).toBe(route.path);
    }
  });

  it('@All gắn quyền thì báo lỗi (bảng permissions không nhận method ALL)', async () => {
    app = await createApp([AdminJobsController]);
    expect(() => app.get(AdminRouteScanner).scanAdminRoutes()).toThrow(
      'AdminJobsController.runJob',
    );
  });

  it('2 hàm cùng method + path thì báo lỗi nêu cả 2 hàm', async () => {
    app = await createApp([
      FirstDuplicateController,
      SecondDuplicateController,
    ]);
    expect(() => app.get(AdminRouteScanner).scanAdminRoutes()).toThrow(
      'FirstDuplicateController.createFirst và SecondDuplicateController.createSecond',
    );
  });

  it('module quá dài hoặc name rỗng thì báo lỗi nêu tên hàm', async () => {
    app = await createApp([LongModuleController]);
    expect(() => app.get(AdminRouteScanner).scanAdminRoutes()).toThrow(
      'LongModuleController.getLong',
    );
    await app.close();

    app = await createApp([BlankNameController]);
    expect(() => app.get(AdminRouteScanner).scanAdminRoutes()).toThrow(
      'BlankNameController.getBlank',
    );
  });
});

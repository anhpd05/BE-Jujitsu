import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { buildErrorBody } from './service-exception.filter';

describe('buildErrorBody', () => {
  it('mã nghiệp vụ trong message thành code', () => {
    expect(
      buildErrorBody(
        new NotFoundException('MISSION_NOT_FOUND'),
        'identity',
        'r1',
      ),
    ).toEqual({
      statusCode: 404,
      code: 'MISSION_NOT_FOUND',
      message: 'MISSION_NOT_FOUND',
      requestId: 'r1',
      service: 'identity',
    });
  });

  it('message là câu thường thì code lấy theo tên status', () => {
    const body = buildErrorBody(
      new ForbiddenException('Không có quyền.'),
      'competition',
      '',
    );
    expect(body.code).toBe('FORBIDDEN');
    expect(body.message).toBe('Không có quyền.');
  });

  it('lỗi validate (mảng) thành VALIDATION_ERROR kèm details', () => {
    const body = buildErrorBody(
      new BadRequestException([
        'name must be a string',
        'age must be a number',
      ]),
      'commerce',
      'r2',
    );
    expect(body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu không hợp lệ.',
      details: ['name must be a string', 'age must be a number'],
    });
  });

  it('lỗi lạ thành 500 và không lộ nội dung', () => {
    const body = buildErrorBody(
      new Error('connection refused 10.0.0.5'),
      'identity',
      'r3',
    );
    expect(body).toEqual({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Lỗi không mong đợi.',
      requestId: 'r3',
      service: 'identity',
    });
  });
});

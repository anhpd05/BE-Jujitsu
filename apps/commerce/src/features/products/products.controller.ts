import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { LIST_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { CreateProductDto } from './dto/create-product.dto';
import { ListProductsQueryDto } from './dto/list-products-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateVariantDto } from './dto/update-variant.dto';
import { VariantInputDto } from './dto/variant-input.dto';
import type { ProductVariant } from './entities/product-variant.entity';
import type { Product } from './entities/product.entity';
import { ProductsService } from './products.service';
import type { IProductChanges, IVariantChanges } from './types/products.types';

// App của fan: sản phẩm đang bán, không cần đăng nhập.
@Controller('public/products')
export class PublicProductsController {
  constructor(private readonly products: ProductsService) {}

  // Trả một trang sản phẩm đang bán (chỉ biến thể đang bán), mới cập nhật trước; tìm theo tên, lọc nhãn.
  @Public()
  @Get()
  async listProducts(@Query() query: ListProductsQueryDto) {
    const result = await this.products.listProducts({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      search: query.search,
      tag: query.tag,
      onlyForSale: true,
    });
    return { ...result, items: result.items.map(toPublicProductResponse) };
  }

  // Trả chi tiết sản phẩm đang bán và cộng 1 lượt xem; ngừng bán hoặc không có thì 404 PRODUCT_NOT_FOUND.
  @Public()
  @Get(':id')
  async getProduct(@Param('id', ParseDbIdPipe) id: number) {
    return toPublicProductResponse(await this.products.getProductForSale(id));
  }
}

// CMS quản lý sản phẩm. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/products')
export class AdminProductsController {
  constructor(private readonly products: ProductsService) {}

  // Trả một trang sản phẩm (cả sản phẩm ngừng bán) kèm mọi biến thể; tìm theo tên, lọc nhãn, đang bán.
  @AdminRoute('PRODUCTS_LIST')
  @Get()
  async listProducts(@Query() query: ListProductsQueryDto) {
    const result = await this.products.listProducts({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      search: query.search,
      tag: query.tag,
      isActive: query.is_active,
      onlyForSale: false,
    });
    return { ...result, items: result.items.map(toAdminProductResponse) };
  }

  // Trả chi tiết sản phẩm kèm mọi biến thể; không có thì 404.
  @AdminRoute('PRODUCTS_DETAIL')
  @Get(':id')
  async getProduct(@Param('id', ParseDbIdPipe) id: number) {
    return toAdminProductResponse(await this.products.getProduct(id));
  }

  // Tạo sản phẩm cùng các biến thể (201); tên biến thể trùng nhau thì 400.
  @AdminRoute('PRODUCTS_CREATE')
  @Post()
  async createProduct(@Body() dto: CreateProductDto) {
    return toAdminProductResponse(
      await this.products.createProduct({
        name: dto.name,
        description: dto.description,
        specs: dto.specs,
        imageUrl: dto.image_url,
        images: dto.images,
        defaultPrice: dto.default_price,
        displayPrice: dto.display_price,
        optionLabel: dto.option_label,
        tag: dto.tag,
        isActive: dto.is_active,
        variants: dto.variants.map((variant) => ({
          name: variant.name,
          price: variant.price,
          displayPrice: variant.display_price,
          stock: variant.stock,
        })),
      }),
    );
  }

  // Sửa thông tin sản phẩm (gồm is_active để ngừng bán), trả sản phẩm sau khi sửa; body rỗng thì 400.
  @AdminRoute('PRODUCTS_UPDATE')
  @Patch(':id')
  async updateProduct(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateProductDto,
  ) {
    const changes: IProductChanges = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.description !== undefined) changes.description = dto.description;
    if (dto.specs !== undefined) changes.specs = dto.specs;
    if (dto.image_url !== undefined) changes.imageUrl = dto.image_url;
    if (dto.images !== undefined) changes.images = dto.images;
    if (dto.default_price !== undefined) {
      changes.defaultPrice = dto.default_price;
    }
    if (dto.display_price !== undefined) {
      changes.displayPrice = dto.display_price;
    }
    if (dto.option_label !== undefined) changes.optionLabel = dto.option_label;
    if (dto.tag !== undefined) changes.tag = dto.tag;
    if (dto.is_active !== undefined) changes.isActive = dto.is_active;
    return toAdminProductResponse(
      await this.products.updateProduct(id, changes),
    );
  }

  // Xóa mềm sản phẩm, trả 204; đã bán được thì 409 PRODUCT_HAS_SALES.
  @AdminRoute('PRODUCTS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteProduct(@Param('id', ParseDbIdPipe) id: number) {
    await this.products.deleteProduct(id);
  }

  // Thêm biến thể vào sản phẩm, trả sản phẩm sau khi thêm; tên trùng thì 409.
  @AdminRoute('PRODUCT_VARIANTS_CREATE')
  @Post(':id/variants')
  async addVariant(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: VariantInputDto,
  ) {
    return toAdminProductResponse(
      await this.products.addVariant(id, {
        name: dto.name,
        price: dto.price,
        displayPrice: dto.display_price,
        stock: dto.stock,
      }),
    );
  }
}

// CMS sửa, xóa từng biến thể theo id.
@Controller('admin/variants')
export class AdminVariantsController {
  constructor(private readonly products: ProductsService) {}

  // Sửa biến thể (tên, giá, tồn kho, ngừng bán), trả sản phẩm chứa nó; body rỗng thì 400, tên trùng thì 409.
  @AdminRoute('PRODUCT_VARIANTS_UPDATE')
  @Patch(':id')
  async updateVariant(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateVariantDto,
  ) {
    const changes: IVariantChanges = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.price !== undefined) changes.price = dto.price;
    if (dto.display_price !== undefined) {
      changes.displayPrice = dto.display_price;
    }
    if (dto.stock !== undefined) changes.stock = dto.stock;
    if (dto.is_active !== undefined) changes.isActive = dto.is_active;
    return toAdminProductResponse(
      await this.products.updateVariant(id, changes),
    );
  }

  // Xóa mềm biến thể chưa bán, trả sản phẩm sau khi xóa; đã bán thì 409 VARIANT_SOLD.
  @AdminRoute('PRODUCT_VARIANTS_DELETE')
  @Delete(':id')
  async deleteVariant(@Param('id', ParseDbIdPipe) id: number) {
    return toAdminProductResponse(await this.products.deleteVariant(id));
  }
}

// Đổi biến thể sang response (snake_case); in_stock cho app biết còn hàng không.
function toVariantResponse(variant: ProductVariant) {
  return {
    id: variant.id,
    name: variant.name,
    price: variant.price,
    display_price: variant.displayPrice,
    stock: variant.stock,
    in_stock: variant.stock > 0,
    is_active: variant.isActive,
  };
}

// Đổi sản phẩm sang response cho fan: không có số đã bán từng biến thể, lượt xem, giờ sửa.
function toPublicProductResponse(product: Product) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    specs: product.specs,
    image_url: product.imageUrl,
    images: product.images,
    default_price: product.defaultPrice,
    display_price: product.displayPrice,
    option_label: product.optionLabel,
    tag: product.tag,
    total_sold: product.totalSold,
    variants: product.variants.map(toVariantResponse),
  };
}

// Đổi sản phẩm sang response cho admin (đủ trường, gồm số đã bán từng biến thể).
function toAdminProductResponse(product: Product) {
  return {
    ...toPublicProductResponse(product),
    view_count: product.viewCount,
    is_active: product.isActive,
    variants: product.variants.map((variant) => ({
      ...toVariantResponse(variant),
      sold: variant.sold,
    })),
    created_at: product.createdAt,
    updated_at: product.updatedAt,
  };
}

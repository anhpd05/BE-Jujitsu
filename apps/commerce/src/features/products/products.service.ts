import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, ILike, IsNull, Repository } from 'typeorm';
import type { IPage } from '../../common/types';
import { escapeLike, isUniqueViolation } from '../../common/utils';
import { ProductVariant } from './entities/product-variant.entity';
import { Product } from './entities/product.entity';
import type {
  IProductChanges,
  IProductCreateInput,
  IProductListFilter,
  IVariantChanges,
  IVariantCreateInput,
} from './types/products.types';

// Sản phẩm và biến thể: admin tạo, sửa, ngừng bán; fan xem sản phẩm đang bán. Xóa là xóa mềm: find/findOne tự bỏ dòng
// đã xóa (kể cả biến thể nạp kèm qua relations); update() thì phải tự lọc deletedAt.
@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(ProductVariant)
    private readonly variants: Repository<ProductVariant>,
  ) {}

  // Trả một trang sản phẩm kèm biến thể, mới cập nhật trước; trang của fan chỉ có sản phẩm và biến thể đang bán.
  async listProducts(filter: IProductListFilter): Promise<IPage<Product>> {
    const where: FindOptionsWhere<Product> = {};
    if (filter.search) where.name = ILike(`%${escapeLike(filter.search)}%`);
    if (filter.tag) where.tag = filter.tag;
    if (filter.onlyForSale) where.isActive = true;
    else if (filter.isActive !== undefined) where.isActive = filter.isActive;
    const [items, total] = await this.products.findAndCount({
      where,
      relations: { variants: true },
      // Thêm id để thứ tự luôn cố định khi nhiều sản phẩm cùng giờ sửa: lật trang không lặp hay sót dòng.
      order: { updatedAt: 'DESC', id: 'DESC', variants: { id: 'ASC' } },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    });
    if (filter.onlyForSale) items.forEach(keepActiveVariants);
    return { items, total, page: filter.page, limit: filter.limit };
  }

  // Trả một sản phẩm kèm mọi biến thể (admin); không có thì 404 PRODUCT_NOT_FOUND.
  async getProduct(id: number): Promise<Product> {
    const product = await this.products.findOne({
      where: { id },
      relations: { variants: true },
      order: { variants: { id: 'ASC' } },
    });
    if (!product) throw new NotFoundException('PRODUCT_NOT_FOUND');
    return product;
  }

  // Trả sản phẩm đang bán cho fan (chỉ biến thể đang bán) và cộng 1 lượt xem; ngừng bán hoặc không có thì 404.
  async getProductForSale(id: number): Promise<Product> {
    const product = await this.getProduct(id);
    if (!product.isActive) throw new NotFoundException('PRODUCT_NOT_FOUND');
    await this.products.increment({ id, deletedAt: IsNull() }, 'viewCount', 1);
    keepActiveVariants(product);
    return product;
  }

  // Tạo sản phẩm cùng các biến thể trong một transaction; tên biến thể trùng nhau thì 400, không tạo gì.
  async createProduct(input: IProductCreateInput): Promise<Product> {
    assertUniqueVariantNames(input.variants.map((variant) => variant.name));
    const { variants, ...fields } = input;
    const productId = await this.products.manager.transaction(
      async (manager) => {
        const product = await manager.save(
          manager.create(Product, {
            ...fields,
            description: fields.description ?? '',
            specs: fields.specs ?? [],
            images: fields.images ?? [],
            imageUrl: fields.imageUrl ?? null,
            displayPrice: fields.displayPrice ?? null,
            tag: fields.tag ?? null,
          }),
        );
        await manager.save(
          variants.map((variant) =>
            manager.create(
              ProductVariant,
              toVariantRow(product.id, input.defaultPrice, variant),
            ),
          ),
        );
        return product.id;
      },
    );
    return this.getProduct(productId);
  }

  // Sửa các trường có gửi của sản phẩm; không gửi gì thì 400 EMPTY_UPDATE, không có thì 404.
  async updateProduct(id: number, changes: IProductChanges): Promise<Product> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    await this.getProduct(id);
    await this.products.update({ id, deletedAt: IsNull() }, changes);
    return this.getProduct(id);
  }

  // Xóa mềm sản phẩm và các biến thể; đã có biến thể bán được thì 409 PRODUCT_HAS_SALES (ngừng bán thay vì xóa).
  async deleteProduct(id: number): Promise<void> {
    const product = await this.getProduct(id);
    if (product.variants.some((variant) => variant.sold > 0)) {
      throw new ConflictException('PRODUCT_HAS_SALES');
    }
    await this.products.manager.transaction(async (manager) => {
      await manager.softDelete(ProductVariant, { productId: id });
      await manager.softDelete(Product, { id });
    });
  }

  // Thêm một biến thể vào sản phẩm, trả sản phẩm sau khi thêm; tên trùng biến thể đang có thì 409 VARIANT_NAME_EXISTS.
  async addVariant(
    productId: number,
    input: IVariantCreateInput,
  ): Promise<Product> {
    const product = await this.getProduct(productId);
    const newName = input.name.trim().toLowerCase();
    if (product.variants.some((v) => v.name.trim().toLowerCase() === newName)) {
      throw new ConflictException('VARIANT_NAME_EXISTS');
    }
    await this.saveVariantOrConflict(
      this.variants.create(
        toVariantRow(productId, product.defaultPrice, input),
      ),
    );
    return this.getProduct(productId);
  }

  // Sửa biến thể (giá, tồn kho, tên, ngừng bán), trả sản phẩm chứa nó; không có thì 404, tên trùng thì 409.
  async updateVariant(
    variantId: number,
    changes: IVariantChanges,
  ): Promise<Product> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const variant = await this.findVariantOrThrow(variantId);
    await this.saveVariantOrConflict(Object.assign(variant, changes));
    return this.getProduct(variant.productId);
  }

  // Xóa mềm biến thể chưa bán lần nào; đã bán thì 409 VARIANT_SOLD (ngừng bán thay vì xóa để đơn cũ còn tra được).
  async deleteVariant(variantId: number): Promise<Product> {
    const variant = await this.findVariantOrThrow(variantId);
    if (variant.sold > 0) throw new ConflictException('VARIANT_SOLD');
    await this.variants.softDelete({ id: variantId });
    return this.getProduct(variant.productId);
  }

  // Tìm biến thể chưa xóa; không có thì 404 VARIANT_NOT_FOUND.
  private async findVariantOrThrow(id: number): Promise<ProductVariant> {
    const variant = await this.variants.findOneBy({ id });
    if (!variant) throw new NotFoundException('VARIANT_NOT_FOUND');
    return variant;
  }

  // Lưu biến thể; trùng unique index tên (không phân biệt hoa thường) thì đổi thành 409 VARIANT_NAME_EXISTS.
  private async saveVariantOrConflict(variant: ProductVariant): Promise<void> {
    try {
      await this.variants.save(variant);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('VARIANT_NAME_EXISTS');
      }
      throw err;
    }
  }
}

// Dòng biến thể để insert: giá không gửi thì lấy giá mặc định của sản phẩm.
function toVariantRow(
  productId: number,
  defaultPrice: number,
  input: IVariantCreateInput,
): Partial<ProductVariant> {
  return {
    productId,
    name: input.name,
    price: input.price ?? defaultPrice,
    displayPrice: input.displayPrice ?? null,
    stock: input.stock,
  };
}

// Tên biến thể trong cùng sản phẩm không được trùng (không phân biệt hoa thường), trùng thì 400 VARIANT_NAME_DUPLICATE.
function assertUniqueVariantNames(names: string[]): void {
  const lowered = names.map((name) => name.trim().toLowerCase());
  if (new Set(lowered).size !== lowered.length) {
    throw new BadRequestException('VARIANT_NAME_DUPLICATE');
  }
}

// Trang của fan chỉ hiện biến thể đang bán.
function keepActiveVariants(product: Product): void {
  product.variants = product.variants.filter((variant) => variant.isActive);
}

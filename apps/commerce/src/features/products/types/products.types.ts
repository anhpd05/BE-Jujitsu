import type { IProductSpec, ProductTag } from '../entities/product.entity';

// Một biến thể khi tạo sản phẩm hoặc thêm biến thể; price không có thì lấy giá mặc định của sản phẩm.
export interface IVariantCreateInput {
  name: string;
  price?: number;
  displayPrice?: number | null;
  stock: number;
}

// Dữ liệu tạo sản phẩm đã đổi sang tên trường của entity.
export interface IProductCreateInput {
  name: string;
  description?: string;
  specs?: IProductSpec[];
  imageUrl?: string | null;
  images?: string[];
  defaultPrice: number;
  displayPrice?: number | null;
  optionLabel?: string;
  tag?: ProductTag | null;
  isActive?: boolean;
  variants: IVariantCreateInput[];
}

// Trường được sửa trên sản phẩm; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IProductChanges {
  name?: string;
  description?: string;
  specs?: IProductSpec[];
  imageUrl?: string | null;
  images?: string[];
  defaultPrice?: number;
  displayPrice?: number | null;
  optionLabel?: string;
  tag?: ProductTag | null;
  isActive?: boolean;
}

// Trường được sửa trên biến thể.
export interface IVariantChanges {
  name?: string;
  price?: number;
  displayPrice?: number | null;
  stock?: number;
  isActive?: boolean;
}

// Bộ lọc danh sách sản phẩm; page và limit đã có giá trị mặc định. onlyForSale = trang của fan (chỉ sản phẩm đang bán).
export interface IProductListFilter {
  page: number;
  limit: number;
  search?: string;
  tag?: ProductTag;
  isActive?: boolean;
  onlyForSale: boolean;
}

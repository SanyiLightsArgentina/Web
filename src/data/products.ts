export interface Product {
  id?: number;
  model: string;
  description: string;
  technical_description?: string;
  category_id: number;
  images?: Array<string>;
  contents?: Array<string>;
  videos?: Array<string>;
  new: boolean;
  created_at?: string;
  updated_at?: string;
}
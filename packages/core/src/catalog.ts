export interface Product {
  id?: number
  model: string
  description: string
  technical_description?: string
  category_id: number
  images?: Array<string> | null
  contents?: Array<string> | null
  videos?: Array<string> | null
  new: boolean
  created_at?: string
  updated_at?: string
}

export interface Category {
  id: number
  name: string
  created_at?: string
  updated_at?: string
}

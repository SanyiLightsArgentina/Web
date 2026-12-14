CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (`name`);--> statement-breakpoint
CREATE TABLE `price_list_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`sector` text NOT NULL,
	`family` text NOT NULL,
	`name` text NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	`price` real,
	`is_new` integer DEFAULT false NOT NULL,
	`image` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	`price_per` text DEFAULT '' NOT NULL,
	`pack_type` text DEFAULT '' NOT NULL,
	`pack_qty` integer,
	`pack_area` real
);
--> statement-breakpoint
CREATE INDEX `idx_price_list_items_sort_id` ON `price_list_items` (`sort`,`id`);--> statement-breakpoint
CREATE TABLE `price_list_links` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`label` text NOT NULL,
	`created_at` text NOT NULL,
	`revoked_at` text,
	`expires_at` text,
	`invalidated` integer DEFAULT false NOT NULL,
	`created_by` text,
	`seller` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_list_links_token_unique` ON `price_list_links` (`token`);--> statement-breakpoint
CREATE INDEX `price_list_links_created_by` ON `price_list_links` (`created_by`);--> statement-breakpoint
CREATE INDEX `price_list_links_created_at` ON `price_list_links` (`created_at`);--> statement-breakpoint
CREATE TABLE `price_list_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`updated_on` text NOT NULL,
	`sectors` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`model` text NOT NULL,
	`description` text NOT NULL,
	`images` text DEFAULT '[]' NOT NULL,
	`contents` text DEFAULT '[]' NOT NULL,
	`videos` text DEFAULT '[]' NOT NULL,
	`new` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`technical_description` text,
	`category_id` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_model_unique` ON `products` (`model`);--> statement-breakpoint
CREATE INDEX `idx_products_category_id` ON `products` (`category_id`);--> statement-breakpoint
CREATE INDEX `idx_products_created_at` ON `products` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_products_new` ON `products` (`new`);--> statement-breakpoint
CREATE TABLE `site_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`kind` text NOT NULL,
	`source` text DEFAULT 'site' NOT NULL,
	`product_id` integer,
	`item_id` integer,
	`query` text,
	`results` integer,
	`link_id` text,
	`session_id` text,
	`page` text,
	`channel` text,
	`item_label` text,
	`from_panel` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `site_events_created_at` ON `site_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `site_events_link_id` ON `site_events` (`link_id`);--> statement-breakpoint
CREATE TABLE `site_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`last_sign_in_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE INDEX `idx_users_role` ON `users` (`role`);--> statement-breakpoint
CREATE TABLE `web_vitals_daily` (
	`day` text NOT NULL,
	`route` text NOT NULL,
	`release` text NOT NULL,
	`renderer` text NOT NULL,
	`metric` text NOT NULL,
	`attribution` text DEFAULT '' NOT NULL,
	`samples` integer NOT NULL,
	`buckets` text NOT NULL,
	PRIMARY KEY(`day`, `route`, `release`, `renderer`, `metric`, `attribution`)
);

CREATE INDEX "Category_isActive_sortOrder_name_idx"
  ON "Category"("isActive", "sortOrder", "name");

CREATE INDEX "Product_status_isActive_createdAt_idx"
  ON "Product"("status", "isActive", "createdAt");

CREATE INDEX "Product_categoryId_status_isActive_createdAt_idx"
  ON "Product"("categoryId", "status", "isActive", "createdAt");

CREATE INDEX "Product_status_isActive_price_idx"
  ON "Product"("status", "isActive", "price");

CREATE INDEX "Product_status_isActive_stock_idx"
  ON "Product"("status", "isActive", "stock");

CREATE INDEX "Order_paymentMethod_paymentStatus_createdAt_idx"
  ON "Order"("paymentMethod", "paymentStatus", "createdAt");

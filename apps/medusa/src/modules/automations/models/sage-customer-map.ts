/**
 * (Buyer email lower case, currency) to Sage customer id. Created by
 * Migration20261126100000, currency added by Migration20261130100000 (existing rows are ZAR).
 */
import { model } from "@medusajs/framework/utils"

const SageCustomerMap = model
  .define("sage_customer_map", {
    id: model.id({ prefix: "sage" }).primaryKey(),
    email: model.text(),
    currency: model.text().default("ZAR"),
    sage_customer_id: model.text(),
  })
  .indexes([{ name: "IDX_sage_customer_map_email_currency_unique", on: ["email", "currency"], unique: true }])

export default SageCustomerMap

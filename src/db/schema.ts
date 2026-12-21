/**
 * Dialect-aware schema entrypoint.
 *
 * `schema.pg.ts` and `schema.mysql.ts` define byte-for-byte equivalent tables,
 * so the inferred row types are identical. We expose whichever set matches the
 * configured `DATABASE_URL`, but always present it under the Postgres typings —
 * that keeps every query, route and client component compiled against one
 * stable shape while the runtime objects stay native to the active dialect.
 */
import { isMySql } from "./dialect";
import * as mysql from "./schema.mysql";
import * as pg from "./schema.pg";

const active = (isMySql ? mysql : pg) as unknown as typeof pg;

export const organizations = active.organizations;
export const platformSettings = active.platformSettings;
export const orderPayments = active.orderPayments;
export const paymentProofs = active.paymentProofs;
export const aiUsage = active.aiUsage;
export const taxReceipts = active.taxReceipts;
export const exchangeRates = active.exchangeRates;
export const dayClosings = active.dayClosings;
export const expenses = active.expenses;
export const memberships = active.memberships;
export const users = active.users;
export const sessions = active.sessions;
export const subscriptions = active.subscriptions;
export const payments = active.payments;
export const customers = active.customers;
export const products = active.products;
export const sales = active.sales;
export const saleItems = active.saleItems;
export const purchases = active.purchases;
export const purchaseItems = active.purchaseItems;
export const stockAdjustments = active.stockAdjustments;
export const activityLog = active.activityLog;
export const settings = active.settings;
export const emailVerificationTokens = active.emailVerificationTokens;
export const emailOutbox = active.emailOutbox;
export const payoutAccounts = active.payoutAccounts;
export const payouts = active.payouts;
export const loginEvents = active.loginEvents;
export const vehicles = active.vehicles;
export const bookings = active.bookings;
export const media = active.media;
export const discountCodes = active.discountCodes;
export const shopCustomers = active.shopCustomers;
export const shopSessions = active.shopSessions;
export const shopTokens = active.shopTokens;
export const notifications = active.notifications;
export const invoices = active.invoices;

export type Organization = pg.Organization;
export type Membership = pg.Membership;
export type User = pg.User;
export type Customer = pg.Customer;
export type Product = pg.Product;
export type LoginEvent = pg.LoginEvent;
export type Sale = pg.Sale;
export type SaleItem = pg.SaleItem;
export type Purchase = pg.Purchase;
export type PurchaseItem = pg.PurchaseItem;
export type StockAdjustment = pg.StockAdjustment;
export type Subscription = pg.Subscription;
export type Payment = pg.Payment;
export type Settings = pg.Settings;
export type EmailVerificationToken = pg.EmailVerificationToken;
export type EmailOutboxRow = pg.EmailOutboxRow;
export type PayoutAccount = pg.PayoutAccount;
export type Payout = pg.Payout;
export type Vehicle = pg.Vehicle;
export type Notification = pg.Notification;
export type Invoice = pg.Invoice;
export type TaxReceipt = pg.TaxReceipt;
export type ExchangeRate = pg.ExchangeRate;
export type DayClosing = pg.DayClosing;
export type Booking = pg.Booking;
export type Media = pg.Media;
export type DiscountCode = pg.DiscountCode;
export type ShopCustomer = pg.ShopCustomer;

export { isMySql };

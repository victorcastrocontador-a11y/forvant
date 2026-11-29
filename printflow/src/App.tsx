import { Navigate, Route, Routes } from 'react-router-dom';
import StoreLayout from './layouts/StoreLayout';
import AdminLayout from './layouts/AdminLayout';
import Home from './pages/store/Home';
import Categories from './pages/store/Categories';
import Products from './pages/store/Products';
import ProductDetail from './pages/store/ProductDetail';
import Cart from './pages/store/Cart';
import Checkout from './pages/store/Checkout';
import OrderConfirmation from './pages/store/OrderConfirmation';
import Login from './pages/store/Login';
import Account from './pages/store/Account';
import MyOrders from './pages/store/MyOrders';
import MyOrderDetail from './pages/store/MyOrderDetail';
import NotFound from './pages/NotFound';
import Dashboard from './pages/admin/Dashboard';
import Orders from './pages/admin/Orders';
import Quotes from './pages/admin/Quotes';
import WhatsApp from './pages/admin/WhatsApp';
import Customers from './pages/admin/Customers';
import AdminProducts from './pages/admin/Products';
import PriceRules from './pages/admin/PriceRules';
import Arts from './pages/admin/Arts';
import Production from './pages/admin/Production';
import Finance from './pages/admin/Finance';
import Payables from './pages/admin/Payables';
import Receivables from './pages/admin/Receivables';
import CashFlow from './pages/admin/CashFlow';
import Reports from './pages/admin/Reports';
import UsersPage from './pages/admin/Users';
import SettingsPage from './pages/admin/Settings';

export default function App() {
  return (
    <Routes>
      <Route element={<StoreLayout />}>
        <Route index element={<Home />} />
        <Route path="categorias" element={<Categories />} />
        <Route path="produtos" element={<Products />} />
        <Route path="produto/:id" element={<ProductDetail />} />
        <Route path="carrinho" element={<Cart />} />
        <Route path="checkout" element={<Checkout />} />
        <Route path="pedido-confirmado/:id" element={<OrderConfirmation />} />
        <Route path="login" element={<Login />} />
        <Route path="minha-conta" element={<Account />} />
        <Route path="meus-pedidos" element={<MyOrders />} />
        <Route path="meus-pedidos/:id" element={<MyOrderDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="pedidos" element={<Orders />} />
        <Route path="orcamentos" element={<Quotes />} />
        <Route path="whatsapp" element={<WhatsApp />} />
        <Route path="clientes" element={<Customers />} />
        <Route path="produtos" element={<AdminProducts />} />
        <Route path="precos" element={<PriceRules />} />
        <Route path="artes" element={<Arts />} />
        <Route path="producao" element={<Production />} />
        <Route path="financeiro" element={<Finance />} />
        <Route path="contas-a-pagar" element={<Payables />} />
        <Route path="contas-a-receber" element={<Receivables />} />
        <Route path="fluxo-de-caixa" element={<CashFlow />} />
        <Route path="relatorios" element={<Reports />} />
        <Route path="usuarios" element={<UsersPage />} />
        <Route path="configuracoes" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}

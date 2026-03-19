import { createHashRouter } from "react-router-dom";
import MainLayout from "../components/MainLayout/MainLayout";
import DashboardPage from "../pages/DashboardPage/DashboardPage";
import CollectionPage from "../pages/CollectionPage/CollectionPage";
import SettingPage from "../pages/SettingPage/SettingPage";
import DeviceListPage from "../pages/DeviceListPage/DeviceListPage";
import DeviceDetailsPage from "../pages/DeviceDetailsPage/DeviceDetailsPage";
import RelationshipsPage from "../pages/RelationshipsPage/RelationshipsPage";
import ExportImportPage from "../pages/ExportImportPage/ExportImportPage";

export const router = createHashRouter([
  {
    path: "/",
    element: <MainLayout></MainLayout>,
    children: [
      {
        index: true,
        element: <DashboardPage></DashboardPage>,
      },
      {
        path: "devicelist",
        element: <DeviceListPage></DeviceListPage>,
      },
      {
        path: "collections",
        element: <CollectionPage></CollectionPage>,
      },
      {
        path: "settings",
        element: <SettingPage></SettingPage>,
      },
      {
        path: "devicedetails/:deviceId",
        element: <DeviceDetailsPage></DeviceDetailsPage>,
      },
      {
        path: "relationships",
        element: <RelationshipsPage></RelationshipsPage>,
      },
      {
        path: "transfer",
        element: <ExportImportPage></ExportImportPage>,
      },
    ],
  },
]);

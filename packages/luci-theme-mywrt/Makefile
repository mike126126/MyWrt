include $(TOPDIR)/rules.mk

PKG_NAME:=luci-theme-mywrt
PKG_VERSION:=$(if $(MYWRT_PKG_VERSION),$(MYWRT_PKG_VERSION),0.1.0_alpha1)
PKG_RELEASE:=$(if $(MYWRT_PKG_RELEASE),$(MYWRT_PKG_RELEASE),2)
PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=MyWrt Contributors

include $(INCLUDE_DIR)/package.mk

define Package/luci-theme-mywrt
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=4. Themes
  TITLE:=MyWrt responsive PWA router management UI
  PKGARCH:=all
  DEPENDS:=+luci-base +luci-theme-bootstrap +uhttpd +uhttpd-mod-ubus +mywrt-core
endef

define Package/luci-theme-mywrt/description
  MyWrt standard LuCI theme serving a single responsive PWA at the router root.
  Registers a standard LuCI theme; selecting it opens the responsive MyWrt PWA.
  Preserves the selected theme at installation and native compatibility pages.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Build/Configure
endef

define Build/Compile
endef

define Package/luci-theme-mywrt/install
	$(INSTALL_DIR) $(1)/www/luci-static/mywrt
	$(CP) $(CURDIR)/files/www/luci-static/mywrt/. $(1)/www/luci-static/mywrt/
	$(INSTALL_DATA) $(CURDIR)/files/www/luci-static/mywrt/sw.js $(1)/www/mywrt-sw.js
	$(CP) $(CURDIR)/root/. $(1)/
endef

define Package/luci-theme-mywrt/postinst
#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
/usr/libexec/mywrt/theme-register register
endef

define Package/luci-theme-mywrt/prerm
#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
[ "${PKG_UPGRADE:-0}" = 1 ] && exit 0
/usr/libexec/mywrt/theme-register unregister
endef

$(eval $(call BuildPackage,luci-theme-mywrt))

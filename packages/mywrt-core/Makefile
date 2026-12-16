include $(TOPDIR)/rules.mk

PKG_NAME:=mywrt-core
PKG_VERSION:=0.1.0_alpha1
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=MyWrt Contributors

include $(INCLUDE_DIR)/package.mk

define Package/mywrt-core
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=1. Collections
  TITLE:=MyWrt core read-only rpcd ucode extension and ACL
  PKGARCH:=all
  DEPENDS:=+rpcd +rpcd-mod-ucode +ucode +ucode-mod-fs +luci-base
endef

define Package/mywrt-core/description
  Provides the MyWrt read-only ubus/rpcd ucode extension (/usr/share/rpcd/ucode/mywrt)
  and least-privilege rpcd ACL (/usr/share/rpcd/acl.d/mywrt-core.json) for system,
  network, client, and package discovery. Does not modify network or LuCI configs.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Build/Configure
endef

define Build/Compile
endef

define Package/mywrt-core/install
	$(INSTALL_DIR) $(1)/usr/share/rpcd/ucode
	$(INSTALL_DATA) $(CURDIR)/files/usr/share/rpcd/ucode/mywrt $(1)/usr/share/rpcd/ucode/mywrt
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) $(CURDIR)/files/usr/share/rpcd/acl.d/mywrt-core.json $(1)/usr/share/rpcd/acl.d/mywrt-core.json
endef

define Package/mywrt-core/postinst
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ] && [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || true
fi
exit 0
endef

define Package/mywrt-core/postrm
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ] && [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || true
fi
exit 0
endef

$(eval $(call BuildPackage,mywrt-core))
